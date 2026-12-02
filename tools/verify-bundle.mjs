#!/usr/bin/env node

import { createHash, createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import process from "node:process";

const DEMO_KEY = Buffer.from("BBD1/QNX/EVIDENCE/2026-12-02/DEM", "ascii");
const FRAME_DOMAIN = Buffer.from("BBD1/FRAME/v1", "ascii");
const MANIFEST_DOMAIN = Buffer.from("BBD1/MANIFEST/v1", "ascii");
const HASH_SIZE = 32;
const SUPPORTED_FORMATS = new Set([
  "blackbox-dash-browser-twin/v1",
  "blackbox-dash-browser-twin/v2",
]);

function sha256(data) {
  return createHash("sha256").update(data).digest();
}

function hmacSha256(key, data) {
  return createHmac("sha256", key).update(data).digest();
}

function hexBytes(value, label) {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/i.test(value)) {
    throw new Error(`${label} must be a 64-character hex string`);
  }
  return Buffer.from(value, "hex");
}

function u64(value, label) {
  try {
    const parsed = BigInt(value);
    if (parsed < 0n || parsed > 0xffffffffffffffffn) throw new Error();
    const out = Buffer.alloc(8);
    out.writeBigUInt64LE(parsed);
    return { bytes: out, value: parsed };
  } catch {
    throw new Error(`${label} must be an unsigned 64-bit integer`);
  }
}

function u32(value, label) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 0xffffffff) {
    throw new Error(`${label} must be an unsigned 32-bit integer`);
  }
  const out = Buffer.alloc(4);
  out.writeUInt32LE(parsed);
  return { bytes: out, value: parsed };
}

function paddedLabel(value) {
  if (typeof value !== "string" || Buffer.byteLength(value) >= 32) {
    throw new Error("event.label must be at most 31 UTF-8 bytes");
  }
  const label = Buffer.alloc(32);
  label.write(value, 0, "utf8");
  return label;
}

function frameMac(frame, chainBefore, key) {
  const seq = u64(frame.seq, "frame.seq");
  const ts = u64(frame.ts_ns, "frame.ts_ns");
  const size = u32(frame.size_bytes, "frame.size_bytes");
  const latency = u32(frame.latency_us, "frame.latency_us");
  const digest = hexBytes(frame.sha256, "frame.sha256");
  const header = Buffer.concat([seq.bytes, ts.bytes, size.bytes, latency.bytes]);
  const material = Buffer.concat([FRAME_DOMAIN, chainBefore, header, digest]);
  return hmacSha256(key, sha256(material));
}

function manifestMac(event, key) {
  const dropped = Number(event.dropped_frames);
  const header = Buffer.concat([
    u64(event.id, "event.id").bytes,
    u64(event.trigger_ts_ns, "event.trigger_ts_ns").bytes,
    u64(event.first_seq, "event.first_seq").bytes,
    u64(event.last_seq, "event.last_seq").bytes,
    u64(event.bytes, "event.bytes").bytes,
    u64(event.sealed_ts_ns, "event.sealed_ts_ns").bytes,
    u32(event.type, "event.type").bytes,
    u32(event.frame_count, "event.frame_count").bytes,
    u32(event.post_target, "event.post_target").bytes,
    u32(dropped, "event.dropped_frames").bytes,
  ]);
  const material = Buffer.concat([
    MANIFEST_DOMAIN,
    header,
    paddedLabel(event.label),
    hexBytes(event.chain_root, "event.chain_root"),
    hexBytes(event.initial_chain, "event.initial_chain"),
  ]);
  return hmacSha256(key, sha256(material));
}

function decodeBase64(value, label) {
  if (typeof value !== "string" || value.length === 0 || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    throw new Error(`${label} must be a non-empty base64 string`);
  }
  return Buffer.from(value, "base64");
}

function verifyVisualEvidence(bundle, frames) {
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
    if (!sha256(bytes).equals(hexBytes(visual.sha256, `visual_evidence[${index}].sha256`))) {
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

export function verifyBundle(bundle, key = DEMO_KEY) {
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

  if (!SUPPORTED_FORMATS.has(bundle?.format) || !event || !Array.isArray(frames)) {
    return { ok: false, checks, errors: ["Bundle format or required fields are invalid"] };
  }
  checks.format = true;

  try {
    if (frames.length !== Number(event.frame_count)) throw new Error("frame array length does not match event.frame_count");
    if (frames.length === 0) throw new Error("bundle contains no frames");
    if (String(frames[0].seq) !== String(event.first_seq)) throw new Error("first frame sequence does not match event.first_seq");
    if (String(frames[frames.length - 1].seq) !== String(event.last_seq)) throw new Error("last frame sequence does not match event.last_seq");
    const span = BigInt(event.last_seq) - BigInt(event.first_seq) + 1n;
    const expectedDrops = span > BigInt(frames.length) ? span - BigInt(frames.length) : 0n;
    if (expectedDrops !== BigInt(event.dropped_frames)) throw new Error("dropped_frames does not match the recorded sequence span");
    let totalBytes = 0n;
    for (let index = 1; index < frames.length; index += 1) {
      if (BigInt(frames[index].seq) <= BigInt(frames[index - 1].seq)) {
        throw new Error(`frame sequence is not strictly increasing at index ${index}`);
      }
    }
    for (const frame of frames) totalBytes += BigInt(frame.size_bytes);
    if (totalBytes !== BigInt(event.bytes)) throw new Error("sum of frame sizes does not match event.bytes");
    checks.sequenceMetadata = true;
  } catch (error) {
    errors.push(error.message);
  }

  try {
    if (bundle.format.endsWith("/v2")) {
      for (let index = 0; index < frames.length; index += 1) {
        const frame = frames[index];
        if (frame.payload_encoding !== "utf-8" || typeof frame.payload !== "string") {
          throw new Error(`frames[${index}] does not contain a UTF-8 payload`);
        }
        const payload = Buffer.from(frame.payload, "utf8");
        if (!sha256(payload).equals(hexBytes(frame.sha256, `frames[${index}].sha256`))) {
          throw new Error(`payload digest mismatch at frame #${index + 1}`);
        }
        if (payload.length !== Number(frame.size_bytes)) {
          throw new Error(`payload size mismatch at frame #${index + 1}`);
        }
      }
      verifyVisualEvidence(bundle, frames);
    }
    checks.payloadDigests = true;
  } catch (error) {
    errors.push(error.message);
  }

  let computedRoot = null;
  try {
    let chain = hexBytes(event.initial_chain, "event.initial_chain");
    for (let index = 0; index < frames.length; index += 1) {
      const frame = frames[index];
      const claimedBefore = hexBytes(frame.chain_before, `frames[${index}].chain_before`);
      if (!claimedBefore.equals(chain)) throw new Error(`chain_before mismatch at frame #${index + 1}`);
      const mac = frameMac(frame, chain, key);
      const claimedMac = hexBytes(frame.frame_mac, `frames[${index}].frame_mac`);
      if (!mac.equals(claimedMac)) throw new Error(`frame MAC mismatch at frame #${index + 1}`);
      chain = sha256(Buffer.concat([chain, mac]));
    }
    computedRoot = chain;
    checks.frameChain = true;
  } catch (error) {
    errors.push(error.message);
  }

  try {
    if (!computedRoot) throw new Error("cannot check event root without a valid frame chain");
    const claimedRoot = hexBytes(event.chain_root, "event.chain_root");
    if (!computedRoot.equals(claimedRoot)) throw new Error("computed chain root does not match event.chain_root");
    checks.eventRoot = true;
  } catch (error) {
    errors.push(error.message);
  }

  try {
    const computed = manifestMac(event, key);
    const claimed = hexBytes(event.manifest_mac, "event.manifest_mac");
    if (!computed.equals(claimed)) throw new Error("manifest MAC does not match the signed event metadata");
    checks.manifestMac = true;
  } catch (error) {
    errors.push(error.message);
  }

  return { ok: Object.values(checks).every(Boolean), checks, errors };
}

async function main() {
  const file = process.argv[2];
  if (!file) {
    console.error("usage: node tools/verify-bundle.mjs <blackbox-evidence.json>");
    process.exit(2);
  }
  const bundle = JSON.parse(await readFile(file, "utf8"));
  const configuredKey = process.env.BLACKBOX_KEY_HEX;
  const key = configuredKey ? Buffer.from(configuredKey, "hex") : DEMO_KEY;
  if (key.length !== HASH_SIZE) {
    console.error("BLACKBOX_KEY_HEX must decode to exactly 32 bytes");
    process.exit(2);
  }
  const result = verifyBundle(bundle, key);
  for (const [name, passed] of Object.entries(result.checks)) {
    console.log(`${passed ? "PASS" : "FAIL"}  ${name}`);
  }
  for (const error of result.errors) console.error(`      ${error}`);
  console.log(result.ok ? "BUNDLE VERIFIED" : "BUNDLE REJECTED");
  process.exit(result.ok ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await main();
}
