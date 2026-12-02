export const BB_MAX_EVENTS = 4;
export const BB_FRAME_RECORD_SIZE = 120;
export const BB_HASH_SIZE = 32;
export const DEMO_KEY_TEXT = "BBD1/QNX/EVIDENCE/2026-12-02/DEM";
const MAX_RETAINED_PAYLOADS = 6000;

const SCRATCH_OFFSETS = {
  key: 0,
  digest: 64,
  label: 128,
  content: 256,
  frameBuffer: 8192,
  replacement: 8192 + BB_FRAME_RECORD_SIZE * 3000,
};

const DEMO_KEY = new Uint8Array([
  0x42, 0x42, 0x44, 0x31, 0x2f, 0x51, 0x4e, 0x58,
  0x2f, 0x45, 0x56, 0x49, 0x44, 0x45, 0x4e, 0x43,
  0x45, 0x2f, 0x32, 0x30, 0x32, 0x36, 0x2d, 0x31,
  0x32, 0x2d, 0x30, 0x32, 0x2f, 0x44, 0x45, 0x4d,
]);

function hex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function asBytes(memory, ptr, length) {
  return new Uint8Array(memory.buffer, ptr, length);
}

function readU64(view, offset) {
  return view.getBigUint64(offset, true);
}

function readU32(view, offset) {
  return view.getUint32(offset, true);
}

function parseFrame(view, offset) {
  return {
    seq: readU64(view, offset),
    tsNs: readU64(view, offset + 8),
    sizeBytes: readU32(view, offset + 16),
    latencyUs: readU32(view, offset + 20),
    digest: hex(new Uint8Array(view.buffer, offset + 24, BB_HASH_SIZE)),
    chainBefore: hex(new Uint8Array(view.buffer, offset + 56, BB_HASH_SIZE)),
    mac: hex(new Uint8Array(view.buffer, offset + 88, BB_HASH_SIZE)),
  };
}

export class BlackBoxEngine {
  constructor(instance) {
    this.instance = instance;
    this.e = instance.exports;
    const heapBase = Number(this.e.__heap_base?.value);
    if (!Number.isSafeInteger(heapBase) || heapBase <= 0) {
      throw new Error("Evidence engine did not expose a safe scratch-memory base");
    }
    this.ptr = Object.fromEntries(
      Object.entries(SCRATCH_OFFSETS).map(([name, offset]) => [name, heapBase + offset]),
    );
    this.memory = () => new Uint8Array(this.e.memory.buffer);
    this.view = () => new DataView(this.e.memory.buffer);
    this.encoder = new TextEncoder();
    this.knownEvents = new Set();
    this.payloads = new Map();
    this.visuals = new Map();
  }

  static async load(url = "./engine.wasm") {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Unable to load evidence engine (${response.status})`);
    const bytes = await response.arrayBuffer();
    return this.fromBytes(bytes);
  }

  static async fromBytes(bytes) {
    const { instance } = await WebAssembly.instantiate(bytes, {});
    return new BlackBoxEngine(instance);
  }

  init() {
    asBytes(this.memory(), this.ptr.key, BB_HASH_SIZE).set(DEMO_KEY);
    if (this.e.bb_init(this.ptr.key) !== 0) throw new Error("Evidence engine initialization failed");
    this.e.bb_set_event_id_base(BigInt(Date.now()) * 1000n);
    this.payloads.clear();
    this.visuals.clear();
  }

  reset() {
    this.e.bb_reset();
    this.e.bb_set_event_id_base(BigInt(Date.now()) * 1000n);
    this.knownEvents.clear();
    this.payloads.clear();
    this.visuals.clear();
  }

  ingestFrame({ seq, tsNs, payload, latencyUs = 780 }) {
    const text = this.encoder.encode(payload);
    if (text.length > 4096) throw new Error("Frame payload is too large");
    asBytes(this.memory(), this.ptr.content, text.length).set(text);
    this.e.bb_sha256(this.ptr.content, text.length, this.ptr.digest);
    const rc = this.e.bb_ingest_frame(BigInt(seq), BigInt(tsNs), this.ptr.digest, text.length, latencyUs);
    if (rc !== 0) throw new Error(`Frame ${seq} was rejected (${rc})`);
    this.payloads.set(String(seq), payload);
    if (this.payloads.size > MAX_RETAINED_PAYLOADS) {
      const oldest = this.payloads.keys().next().value;
      this.payloads.delete(oldest);
    }
  }

  trigger(type, tsNs, preFrames, postFrames, label) {
    const fullLabel = this.encoder.encode(label);
    let labelLength = Math.min(fullLabel.length, 31);
    while (labelLength > 0 && (fullLabel[labelLength] & 0xc0) === 0x80)
      labelLength -= 1;
    const labelBytes = fullLabel.subarray(0, labelLength);
    asBytes(this.memory(), this.ptr.label, 32).fill(0);
    asBytes(this.memory(), this.ptr.label, labelBytes.length).set(labelBytes);
    return this.e.bb_trigger(type, BigInt(tsNs), preFrames, postFrames, this.ptr.label);
  }

  stats() {
    return {
      framesIngested: Number(this.e.bb_stat_frames_ingested()),
      framesDropped: Number(this.e.bb_stat_frames_dropped()),
      framesEvicted: Number(this.e.bb_stat_frames_evicted()),
      eventsSealed: Number(this.e.bb_stat_events_sealed()),
      lastSeq: Number(this.e.bb_stat_last_seq()),
      lastTsNs: Number(this.e.bb_stat_last_ts_ns()),
      ringCount: this.e.bb_stat_ring_count(),
      ringCapacity: this.e.bb_stat_ring_capacity(),
      lastLatencyUs: this.e.bb_stat_last_latency_us(),
      maxLatencyUs: this.e.bb_stat_max_latency_us(),
      activeEvent: this.e.bb_stat_active_event(),
      chain: this.chain(),
    };
  }

  chain() {
    this.e.bb_copy_chain(this.ptr.digest);
    return hex(asBytes(this.memory(), this.ptr.digest, BB_HASH_SIZE));
  }

  event(index) {
    if (!this.e.bb_event_used(index)) return null;
    this.e.bb_event_label(index, this.ptr.label, 32);
    const labelLength = new Uint8Array(this.memory().buffer, this.ptr.label, 32).indexOf(0);
    const label = new TextDecoder().decode(
      asBytes(this.memory(), this.ptr.label, labelLength >= 0 ? labelLength : 32),
    );
    this.e.bb_event_root(index, this.ptr.digest);
    const root = hex(asBytes(this.memory(), this.ptr.digest, BB_HASH_SIZE));
    this.e.bb_event_manifest_mac(index, this.ptr.digest);
    const manifestMac = hex(asBytes(this.memory(), this.ptr.digest, BB_HASH_SIZE));
    this.e.bb_event_initial_chain(index, this.ptr.digest);
    const initialChain = hex(asBytes(this.memory(), this.ptr.digest, BB_HASH_SIZE));
    return {
      index,
      id: this.e.bb_event_id(index).toString(),
      state: this.e.bb_event_state_value(index),
      type: this.e.bb_event_type_value(index),
      label,
      triggerTsNs: this.e.bb_event_trigger_ts(index).toString(),
      sealedTsNs: this.e.bb_event_sealed_ts(index).toString(),
      firstSeq: Number(this.e.bb_event_first_seq(index)),
      lastSeq: Number(this.e.bb_event_last_seq(index)),
      bytes: Number(this.e.bb_event_bytes(index)),
      frameCount: this.e.bb_event_frame_count(index),
      droppedFrames: this.e.bb_event_dropped_frames(index),
      root,
      manifestMac,
      initialChain,
      postTarget: this.e.bb_event_post_target(index),
      verified: this.e.bb_verify_event(index) === 1,
    };
  }

  events() {
    const result = [];
    for (let i = 0; i < BB_MAX_EVENTS; i += 1) {
      const event = this.event(i);
      if (event) result.push(event);
    }
    return result;
  }

  recentFrames(count = 12) {
    const copied = this.e.bb_copy_recent_frames(this.ptr.frameBuffer, count);
    const view = this.view();
    const frames = [];
    for (let i = 0; i < copied; i += 1) {
      frames.push(parseFrame(view, this.ptr.frameBuffer + i * BB_FRAME_RECORD_SIZE));
    }
    return frames;
  }

  eventFrames(index, count = 200) {
    const copied = this.e.bb_copy_event_frames(index, this.ptr.frameBuffer, count);
    const view = this.view();
    const frames = [];
    for (let i = 0; i < copied; i += 1) {
      frames.push(parseFrame(view, this.ptr.frameBuffer + i * BB_FRAME_RECORD_SIZE));
    }
    return frames;
  }

  verify(index) {
    return this.e.bb_verify_event(index) === 1;
  }

  verifyWithMutation(index, frameIndex, replacement) {
    asBytes(this.memory(), this.ptr.replacement, BB_HASH_SIZE).set(replacement);
    return this.e.bb_verify_event_with_digest(index, frameIndex, this.ptr.replacement) === 1;
  }

  mutationDigest(originalHex, salt = 0x5a) {
    const bytes = new Uint8Array(32);
    for (let i = 0; i < 32; i += 1) {
      bytes[i] = parseInt(originalHex.slice(i * 2, i * 2 + 2), 16) ^ (salt + i);
    }
    return bytes;
  }

  payloadFor(seq) {
    return this.payloads.get(String(seq));
  }

  addVisual(seq, visual) {
    this.visuals.set(String(seq), visual);
  }

  visualFor(seq) {
    return this.visuals.get(String(seq));
  }
}

export function createEvidenceBundle(engine, index) {
  const event = engine.event(index);
  if (!event) throw new Error("The selected evidence event is no longer resident");
  const visualEvidence = [];
  const frames = engine.eventFrames(index, 3000).map((frame) => {
    const payload = engine.payloadFor(frame.seq);
    if (typeof payload !== "string") {
      throw new Error(`Frame ${frame.seq} payload is no longer resident; cannot export an incomplete bundle`);
    }
    let parsedPayload = null;
    try {
      parsedPayload = JSON.parse(payload);
    } catch {
      // A malformed visual anchor will be rejected by the independent verifier.
    }
    if (typeof parsedPayload?.visual_sha256 === "string") {
      const visual = engine.visualFor(frame.seq);
      if (!visual || visual.sha256 !== parsedPayload.visual_sha256) {
        throw new Error(`Frame ${frame.seq} visual evidence is no longer resident; cannot export an incomplete bundle`);
      }
      visualEvidence.push({
        seq: frame.seq.toString(),
        sha256: visual.sha256,
        mime: visual.mime,
        width: visual.width,
        height: visual.height,
        encoding: "base64",
        data: visual.data,
      });
    }
    return {
      seq: frame.seq.toString(),
      ts_ns: frame.tsNs.toString(),
      size_bytes: frame.sizeBytes,
      latency_us: frame.latencyUs,
      payload_encoding: "utf-8",
      payload,
      sha256: frame.digest,
      chain_before: frame.chainBefore,
      frame_mac: frame.mac,
    };
  });
  return {
    format: "blackbox-dash-browser-twin/v2",
    warning: "DEMO KEY. This bundle is a browser digital-twin artifact, not certified legal evidence. Production signing must use a protected device key and the native QNX sealer.",
    generated_at: new Date().toISOString(),
    event: {
      id: event.id,
      label: event.label,
      type: event.type,
      state: event.state,
      trigger_ts_ns: event.triggerTsNs,
      sealed_ts_ns: event.sealedTsNs,
      first_seq: event.firstSeq,
      last_seq: event.lastSeq,
      frame_count: event.frameCount,
      dropped_frames: event.droppedFrames,
      bytes: event.bytes,
      chain_root: event.root,
      manifest_mac: event.manifestMac,
      initial_chain: event.initialChain,
      post_target: event.postTarget,
      verified: event.verified,
    },
    frames,
    visual_evidence: visualEvidence,
  };
}
