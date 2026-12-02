const HASH_SIZE = 32;
const LABEL_SIZE = 32;
const FRAME_DOMAIN = new TextEncoder().encode("BBD1/FRAME/v1");
const MANIFEST_DOMAIN = new TextEncoder().encode("BBD1/MANIFEST/v1");
const SUPPORTED_FORMATS = new Set([
  "blackbox-dash-browser-twin/v1",
  "blackbox-dash-browser-twin/v2",
]);

export const DEMO_KEY_TEXT = "BBD1/QNX/EVIDENCE/2026-12-02/DEM";

function concatBytes(...chunks) {
  const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const out = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function hexBytes(value, label) {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/i.test(value)) {
    throw new Error(`${label} must be a 64-character hex string`);
  }
  const out = new Uint8Array(HASH_SIZE);
  for (let index = 0; index < HASH_SIZE; index += 1) {
    out[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return out;
}

function unsignedBytes(value, byteLength, label) {
  let parsed;
  try {
    parsed = BigInt(value);
  } catch {
    throw new Error(`${label} must be an unsigned integer`);
  }
  const maximum = (1n << BigInt(byteLength * 8)) - 1n;
  if (parsed < 0n || parsed > maximum) {
    throw new Error(`${label} is outside the unsigned ${byteLength * 8}-bit range`);
  }
  const out = new Uint8Array(byteLength);
  for (let index = 0; index < byteLength; index += 1) {
    out[index] = Number((parsed >> BigInt(index * 8)) & 0xffn);
  }
  return { bytes: out, value: parsed };
}

function paddedLabel(value) {
  if (typeof value !== "string") throw new Error("event.label must be a string");
  const encoded = new TextEncoder().encode(value);
  if (encoded.length >= LABEL_SIZE) throw new Error("event.label must be at most 31 UTF-8 bytes");
  const out = new Uint8Array(LABEL_SIZE);
  out.set(encoded);
  return out;
}

function equalBytes(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left[index] ^ right[index];
  return difference === 0;
}

function webCrypto() {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Web Crypto is unavailable in this browser or runtime");
  }
  return globalThis.crypto.subtle;
}

async function sha256(bytes) {
  return new Uint8Array(await webCrypto().digest("SHA-256", bytes));
}

async function hmacSha256(key, bytes) {
  return new Uint8Array(await webCrypto().sign("HMAC", key, bytes));
}

async function frameMac(frame, chainBefore, signingKey) {
  const seq = unsignedBytes(frame.seq, 8, "frame.seq");
  const timestamp = unsignedBytes(frame.ts_ns, 8, "frame.ts_ns");
  const size = unsignedBytes(frame.size_bytes, 4, "frame.size_bytes");
  const latency = unsignedBytes(frame.latency_us, 4, "frame.latency_us");
  const digest = hexBytes(frame.sha256, "frame.sha256");
  const material = concatBytes(
    FRAME_DOMAIN,
    chainBefore,
    seq.bytes,
    timestamp.bytes,
    size.bytes,
    latency.bytes,
    digest,
  );
  return hmacSha256(signingKey, await sha256(material));
}

async function manifestMac(event, signingKey) {
  const header = concatBytes(
    unsignedBytes(event.id, 8, "event.id").bytes,
    unsignedBytes(event.trigger_ts_ns, 8, "event.trigger_ts_ns").bytes,
    unsignedBytes(event.first_seq, 8, "event.first_seq").bytes,
    unsignedBytes(event.last_seq, 8, "event.last_seq").bytes,
    unsignedBytes(event.bytes, 8, "event.bytes").bytes,
    unsignedBytes(event.sealed_ts_ns, 8, "event.sealed_ts_ns").bytes,
    unsignedBytes(event.type, 4, "event.type").bytes,
    unsignedBytes(event.frame_count, 4, "event.frame_count").bytes,
    unsignedBytes(event.post_target, 4, "event.post_target").bytes,
    unsignedBytes(event.dropped_frames, 4, "event.dropped_frames").bytes,
  );
  const material = concatBytes(
    MANIFEST_DOMAIN,
    header,
    paddedLabel(event.label),
    hexBytes(event.chain_root, "event.chain_root"),
    hexBytes(event.initial_chain, "event.initial_chain"),
  );
  return hmacSha256(signingKey, await sha256(material));
}

function decodeBase64(value, label) {
  if (typeof value !== "string" || value.length === 0 || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    throw new Error(`${label} must be a non-empty base64 string`);
  }
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function verifyVisualEvidence(bundle, frames) {
  const visuals = bundle.visual_evidence ?? [];
  if (!Array.isArray(visuals)) throw new Error("visual_evidence must be an array when present");
  const bySequence = new Map();
  for (let index = 0; index < visuals.length; index += 1) {
    const visual = visuals[index];
    if (!visual || typeof visual !== "object") throw new Error(`visual_evidence[${index}] is not an object`);
    const sequence = String(visual.seq);
    if (!/^\d+$/.test(sequence)) throw new Error(`visual_evidence[${index}].seq must be an unsigned integer`);
    if (bySequence.has(sequence)) throw new Error(`visual_evidence contains duplicate sequence ${sequence}`);
    if (visual.encoding !== "base64") throw new Error(`visual_evidence[${index}].encoding must be base64`);
    if (visual.mime !== "image/jpeg") throw new Error(`visual_evidence[${index}].mime must be image/jpeg`);
    if (!Number.isInteger(visual.width) || !Number.isInteger(visual.height) || visual.width <= 0 || visual.height <= 0) {
      throw new Error(`visual_evidence[${index}] has invalid dimensions`);
    }
    const bytes = decodeBase64(visual.data, `visual_evidence[${index}].data`);
    if (!equalBytes(await sha256(bytes), hexBytes(visual.sha256, `visual_evidence[${index}].sha256`))) {
      throw new Error(`visual attachment digest mismatch at sequence ${sequence}`);
    }
    bySequence.set(sequence, { visual, bytes });
  }

  const referenced = new Set();
  for (let index = 0; index < frames.length; index += 1) {
    const frame = frames[index];
    let payload;
    try {
      payload = JSON.parse(frame.payload);
    } catch {
      continue;
    }
    if (!Object.hasOwn(payload, "visual_sha256")) continue;
    const sequence = String(frame.seq);
    const entry = bySequence.get(sequence);
    if (!entry) throw new Error(`frame ${sequence} references a missing visual attachment`);
    if (entry.visual.sha256 !== payload.visual_sha256) {
      throw new Error(`frame ${sequence} visual digest does not match its attachment`);
    }
    if (entry.visual.mime !== payload.visual_mime) {
      throw new Error(`frame ${sequence} visual MIME does not match its attachment`);
    }
    if (entry.visual.width !== payload.visual_width || entry.visual.height !== payload.visual_height) {
      throw new Error(`frame ${sequence} visual dimensions do not match its attachment`);
    }
    if (payload.visual_bytes !== undefined && entry.bytes.length !== Number(payload.visual_bytes)) {
      throw new Error(`frame ${sequence} visual byte count does not match its attachment`);
    }
    referenced.add(sequence);
  }

  if (referenced.size !== bySequence.size) {
    throw new Error("visual_evidence contains an attachment not referenced by any signed frame");
  }
}

export async function verifyBundle(bundle, key = DEMO_KEY_TEXT) {
  const checks = {
    format: false,
    sequenceMetadata: false,
    payloadDigests: false,
    frameChain: false,
    eventRoot: false,
    manifestMac: false,
  };
  const errors = [];
  const event = bundle?.event;
  const frames = bundle?.frames;
  const version = SUPPORTED_FORMATS.has(bundle?.format) ? bundle.format.slice(-2) : null;

  if (!version || !event || !Array.isArray(frames)) {
    return { ok: false, checks, errors: ["Bundle format or required fields are invalid"] };
  }
  checks.format = true;

  let signingKey = null;
  try {
    const keyBytes = typeof key === "string" ? new TextEncoder().encode(key) : key;
    if (!(keyBytes instanceof Uint8Array) || keyBytes.length !== HASH_SIZE) {
      throw new Error("Verification key must be exactly 32 bytes");
    }
    signingKey = await webCrypto().importKey(
      "raw",
      keyBytes,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
  } catch (error) {
    errors.push(error.message);
  }

  try {
    if (frames.length !== Number(event.frame_count)) {
      throw new Error("frame array length does not match event.frame_count");
    }
    if (frames.length === 0) throw new Error("bundle contains no frames");
    if (String(frames[0].seq) !== String(event.first_seq)) {
      throw new Error("first frame sequence does not match event.first_seq");
    }
    if (String(frames[frames.length - 1].seq) !== String(event.last_seq)) {
      throw new Error("last frame sequence does not match event.last_seq");
    }
    const span = BigInt(event.last_seq) - BigInt(event.first_seq) + 1n;
    const expectedDrops = span > BigInt(frames.length) ? span - BigInt(frames.length) : 0n;
    if (expectedDrops !== BigInt(event.dropped_frames)) {
      throw new Error("dropped_frames does not match the recorded sequence span");
    }
    let totalBytes = 0n;
    for (let index = 0; index < frames.length; index += 1) {
      totalBytes += BigInt(frames[index].size_bytes);
      if (index > 0 && BigInt(frames[index].seq) <= BigInt(frames[index - 1].seq)) {
        throw new Error(`frame sequence is not strictly increasing at index ${index}`);
      }
    }
    if (totalBytes !== BigInt(event.bytes)) {
      throw new Error("sum of frame sizes does not match event.bytes");
    }
    checks.sequenceMetadata = true;
  } catch (error) {
    errors.push(error.message);
  }

  try {
    if (version === "v2") {
      const encoder = new TextEncoder();
      for (let index = 0; index < frames.length; index += 1) {
        const frame = frames[index];
        if (frame.payload_encoding !== "utf-8" || typeof frame.payload !== "string") {
          throw new Error(`frames[${index}] does not contain a UTF-8 payload`);
        }
        const payloadDigest = await sha256(encoder.encode(frame.payload));
        if (!equalBytes(payloadDigest, hexBytes(frame.sha256, `frames[${index}].sha256`))) {
          throw new Error(`payload digest mismatch at frame #${index + 1}`);
        }
        if (BigInt(encoder.encode(frame.payload).length) !== BigInt(frame.size_bytes)) {
          throw new Error(`payload size mismatch at frame #${index + 1}`);
        }
      }
      await verifyVisualEvidence(bundle, frames);
    }
    checks.payloadDigests = true;
  } catch (error) {
    errors.push(error.message);
  }

  let computedRoot = null;
  try {
    if (!signingKey) throw new Error("cannot check the frame chain without a verification key");
    let chain = hexBytes(event.initial_chain, "event.initial_chain");
    for (let index = 0; index < frames.length; index += 1) {
      const frame = frames[index];
      const claimedBefore = hexBytes(frame.chain_before, `frames[${index}].chain_before`);
      if (!equalBytes(claimedBefore, chain)) {
        throw new Error(`chain_before mismatch at frame #${index + 1}`);
      }
      const mac = await frameMac(frame, chain, signingKey);
      const claimedMac = hexBytes(frame.frame_mac, `frames[${index}].frame_mac`);
      if (!equalBytes(mac, claimedMac)) throw new Error(`frame MAC mismatch at frame #${index + 1}`);
      chain = await sha256(concatBytes(chain, mac));
    }
    computedRoot = chain;
    checks.frameChain = true;
  } catch (error) {
    errors.push(error.message);
  }

  try {
    if (!computedRoot) throw new Error("cannot check event root without a valid frame chain");
    if (!equalBytes(computedRoot, hexBytes(event.chain_root, "event.chain_root"))) {
      throw new Error("computed chain root does not match event.chain_root");
    }
    checks.eventRoot = true;
  } catch (error) {
    errors.push(error.message);
  }

  try {
    if (!signingKey) throw new Error("cannot check the manifest without a verification key");
    const computed = await manifestMac(event, signingKey);
    if (!equalBytes(computed, hexBytes(event.manifest_mac, "event.manifest_mac"))) {
      throw new Error("manifest MAC does not match the signed event metadata");
    }
    checks.manifestMac = true;
  } catch (error) {
    errors.push(error.message);
  }

  return {
    ok: Object.values(checks).every(Boolean),
    checks,
    errors,
    verifiedFrames: checks.frameChain ? frames.length : 0,
    verifiedPayloads: checks.payloadDigests && version === "v2" ? frames.length : 0,
    format: bundle.format,
  };
}
