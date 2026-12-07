#!/usr/bin/env node

import { createHash, createHmac } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const HASH_SIZE = 32;
const FRAME_RECORD_SIZE = 120;
const FRAME_DOMAIN = Buffer.from("BBD1/FRAME/v1", "ascii");
const MANIFEST_DOMAIN = Buffer.from("BBD1/MANIFEST/v1", "ascii");
const ATTESTATION_DOMAIN = Buffer.from("BBD1/QNX/SEAL/v2", "ascii");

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
    const bytes = Buffer.alloc(8);
    bytes.writeBigUInt64LE(parsed);
    return { bytes, value: parsed };
  } catch {
    throw new Error(`${label} must be an unsigned 64-bit integer`);
  }
}

function u32(value, label) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 0xffffffff) {
    throw new Error(`${label} must be an unsigned 32-bit integer`);
  }
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(parsed);
  return { bytes, value: parsed };
}

function paddedLabel(value) {
  if (typeof value !== "string" || Buffer.byteLength(value, "utf8") > 32) {
    throw new Error("manifest label must be at most 32 UTF-8 bytes");
  }
  const bytes = Buffer.alloc(32);
  bytes.write(value, 0, "utf8");
  return bytes;
}

function parseKeyValue(text, label) {
  const values = new Map();
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator <= 0) throw new Error(`${label} line ${index + 1} is not key=value`);
    const key = line.slice(0, separator);
    if (values.has(key)) throw new Error(`${label} repeats ${key}`);
    values.set(key, line.slice(separator + 1));
  }
  return values;
}

function requireValue(values, key, label) {
  if (!values.has(key)) throw new Error(`${label} is missing ${key}`);
  return values.get(key);
}

function parseFrames(buffer) {
  if (buffer.length % FRAME_RECORD_SIZE !== 0) {
    throw new Error(`frames.bin length ${buffer.length} is not a multiple of ${FRAME_RECORD_SIZE}`);
  }
  const frames = [];
  for (let offset = 0; offset < buffer.length; offset += FRAME_RECORD_SIZE) {
    frames.push({
      seq: buffer.readBigUInt64LE(offset),
      ts_ns: buffer.readBigUInt64LE(offset + 8),
      size_bytes: buffer.readUInt32LE(offset + 16),
      latency_us: buffer.readUInt32LE(offset + 20),
      sha256: buffer.subarray(offset + 24, offset + 56),
      chain_before: buffer.subarray(offset + 56, offset + 88),
      frame_mac: buffer.subarray(offset + 88, offset + 120),
    });
  }
  return frames;
}

function frameMac(frame, chainBefore, key) {
  const material = Buffer.concat([
    FRAME_DOMAIN,
    chainBefore,
    u64(frame.seq, "frame.seq").bytes,
    u64(frame.ts_ns, "frame.ts_ns").bytes,
    u32(frame.size_bytes, "frame.size_bytes").bytes,
    u32(frame.latency_us, "frame.latency_us").bytes,
    frame.sha256,
  ]);
  return hmacSha256(key, sha256(material));
}

function manifestMac(manifest, key) {
  const header = Buffer.concat([
    u64(requireValue(manifest, "event_id", "manifest"), "event_id").bytes,
    u64(requireValue(manifest, "trigger_ts_ns", "manifest"), "trigger_ts_ns").bytes,
    u64(requireValue(manifest, "first_seq", "manifest"), "first_seq").bytes,
    u64(requireValue(manifest, "last_seq", "manifest"), "last_seq").bytes,
    u64(requireValue(manifest, "bytes", "manifest"), "bytes").bytes,
    u64(requireValue(manifest, "sealed_ts_ns", "manifest"), "sealed_ts_ns").bytes,
    u32(requireValue(manifest, "trigger_type", "manifest"), "trigger_type").bytes,
    u32(requireValue(manifest, "frame_count", "manifest"), "frame_count").bytes,
    u32(requireValue(manifest, "post_target", "manifest"), "post_target").bytes,
    u32(requireValue(manifest, "dropped_frames", "manifest"), "dropped_frames").bytes,
  ]);
  const material = Buffer.concat([
    MANIFEST_DOMAIN,
    header,
    paddedLabel(requireValue(manifest, "label", "manifest")),
    hexBytes(requireValue(manifest, "chain_root", "manifest"), "manifest.chain_root"),
    hexBytes(requireValue(manifest, "initial_chain", "manifest"), "manifest.initial_chain"),
  ]);
  return hmacSha256(key, sha256(material));
}

function attestationMac(manifest, seal, key) {
  const material = Buffer.concat([
    ATTESTATION_DOMAIN,
    u64(requireValue(seal, "event_id", "seal.txt"), "event_id").bytes,
    u64(requireValue(seal, "first_seq", "seal.txt"), "first_seq").bytes,
    u64(requireValue(seal, "last_seq", "seal.txt"), "last_seq").bytes,
    u64(requireValue(seal, "sealed_ts_ns", "seal.txt"), "sealed_ts_ns").bytes,
    u32(requireValue(seal, "frame_count", "seal.txt"), "frame_count").bytes,
    u32(requireValue(seal, "dropped_frames", "seal.txt"), "dropped_frames").bytes,
    hexBytes(requireValue(manifest, "chain_root", "manifest"), "manifest.chain_root"),
    hexBytes(requireValue(manifest, "manifest_mac", "manifest"), "manifest.manifest_mac"),
  ]);
  return hmacSha256(key, sha256(material));
}

export function verifyNativeBundle({ framesBuffer, manifestText, sealText, mediaFiles = {} }, key) {
  const checks = {
    format: false,
    sequenceMetadata: false,
    frameChain: false,
    manifestMac: false,
    sealerAttestation: false,
    mediaBinding: false,
  };
  const errors = [];
  let frames;
  let manifest;
  let seal;
  try {
    if (!(key instanceof Uint8Array) || key.length !== HASH_SIZE) {
      throw new Error("Device key must be exactly 32 bytes");
    }
    manifest = parseKeyValue(manifestText, "manifest.txt");
    seal = parseKeyValue(sealText, "seal.txt");
    if (requireValue(manifest, "format", "manifest.txt") !== "blackbox-dash-qnx/v2") {
      throw new Error("manifest.txt has an unsupported format");
    }
    if (requireValue(seal, "format", "seal.txt") !== "blackbox-dash-qnx-seal/v1") {
      throw new Error("seal.txt has an unsupported format");
    }
    frames = parseFrames(framesBuffer);
    checks.format = true;
  } catch (error) {
    errors.push(error.message);
    return { ok: false, checks, errors, frameCount: 0 };
  }

  try {
    const count = u32(requireValue(manifest, "frame_count", "manifest"), "frame_count").value;
    const first = u64(requireValue(manifest, "first_seq", "manifest"), "first_seq").value;
    const last = u64(requireValue(manifest, "last_seq", "manifest"), "last_seq").value;
    const triggerTs = u64(requireValue(manifest, "trigger_ts_ns", "manifest"), "trigger_ts_ns").value;
    const sealedTs = u64(requireValue(manifest, "sealed_ts_ns", "manifest"), "sealed_ts_ns").value;
    const postTarget = u32(requireValue(manifest, "post_target", "manifest"), "post_target").value;
    const bytes = u64(requireValue(manifest, "bytes", "manifest"), "bytes").value;
    const dropped = u32(requireValue(manifest, "dropped_frames", "manifest"), "dropped_frames").value;
    if (frames.length !== count) throw new Error("frames.bin count does not match manifest frame_count");
    if (frames.length === 0) throw new Error("event contains no frames");
    if (frames[0].seq !== first) throw new Error("first frame does not match manifest first_seq");
    if (frames[frames.length - 1].seq !== last) throw new Error("last frame does not match manifest last_seq");
    let previousTs = null;
    for (const frame of frames) {
      if (previousTs !== null && frame.ts_ns <= previousTs) {
        throw new Error("frame timestamps are not strictly increasing");
      }
      previousTs = frame.ts_ns;
    }
    if (triggerTs < frames[0].ts_ns) {
      throw new Error("manifest trigger timestamp precedes the first retained frame");
    }
    if (sealedTs < triggerTs) {
      throw new Error("manifest sealed timestamp precedes the trigger");
    }
    if (postTarget > 0) {
      if (triggerTs > frames[frames.length - 1].ts_ns) {
        throw new Error("manifest trigger timestamp follows the last retained frame");
      }
      if (sealedTs !== frames[frames.length - 1].ts_ns) {
        throw new Error("manifest sealed timestamp does not match the final frame timestamp");
      }
    } else if (sealedTs !== triggerTs) {
      throw new Error("manual seal timestamp does not match its trigger");
    }
    let total = 0n;
    for (let index = 0; index < frames.length; index += 1) {
      if (index > 0 && frames[index].seq <= frames[index - 1].seq) {
        throw new Error(`frame sequence is not strictly increasing at ${index}`);
      }
      total += BigInt(frames[index].size_bytes);
    }
    if (total !== bytes) throw new Error("frame byte total does not match manifest bytes");
    const span = last - first + 1n;
    const expectedDropped = span > BigInt(frames.length) ? Number(span - BigInt(frames.length)) : 0;
    if (expectedDropped !== dropped) throw new Error("manifest dropped_frames does not match the sequence span");
    checks.sequenceMetadata = true;
  } catch (error) {
    errors.push(error.message);
  }

  let computedRoot = null;
  try {
    let chain = hexBytes(requireValue(manifest, "initial_chain", "manifest"), "manifest.initial_chain");
    if (!frames[0].chain_before.equals(chain)) throw new Error("initial_chain does not match frame #1");
    for (let index = 0; index < frames.length; index += 1) {
      const frame = frames[index];
      if (!frame.chain_before.equals(chain)) throw new Error(`chain_before mismatch at frame #${index + 1}`);
      const mac = frameMac(frame, chain, key);
      if (!mac.equals(frame.frame_mac)) throw new Error(`frame MAC mismatch at frame #${index + 1}`);
      chain = sha256(Buffer.concat([chain, mac]));
    }
    computedRoot = chain;
    checks.frameChain = true;
  } catch (error) {
    errors.push(error.message);
  }

  try {
    if (!computedRoot) throw new Error("cannot verify manifest root without a valid frame chain");
    if (!computedRoot.equals(hexBytes(requireValue(manifest, "chain_root", "manifest"), "manifest.chain_root"))) {
      throw new Error("computed root does not match manifest chain_root");
    }
    const claimed = hexBytes(requireValue(manifest, "manifest_mac", "manifest"), "manifest.manifest_mac");
    if (!manifestMac(manifest, key).equals(claimed)) throw new Error("manifest MAC does not match");
    checks.manifestMac = true;
  } catch (error) {
    errors.push(error.message);
  }

  try {
    const mediaEntries = [];
    for (const [key, value] of manifest) {
      if (key.startsWith("media_")) mediaEntries.push([key, value]);
    }
    if (mediaEntries.length > 0) {
      const bySeq = new Map();
      for (const frame of frames) bySeq.set(frame.seq, frame);
      for (const [key, value] of mediaEntries) {
        const seqText = key.slice("media_".length);
        const seq = u64(seqText, key).value;
        const frame = bySeq.get(seq);
        if (!frame) throw new Error(`${key} references a frame not in the event`);
        const separator = value.indexOf(":");
        if (separator <= 0) throw new Error(`${key} must be <name>:<sha256>`);
        const name = value.slice(0, separator);
        const hashHex = value.slice(separator + 1);
        const media = mediaFiles[name];
        if (!media) throw new Error(`media file ${name} is missing from the bundle`);
        const mediaHash = sha256(media);
        if (!mediaHash.equals(hexBytes(hashHex, `${key}.sha256`))) {
          throw new Error(`media file ${name} hash does not match the manifest`);
        }
        if (!frame.sha256.equals(mediaHash)) {
          throw new Error(`frame ${seqText} digest does not match its media file ${name}`);
        }
      }
    }
    checks.mediaBinding = true;
  } catch (error) {
    errors.push(error.message);
  }

  try {
    if (manifest.get("event_id") !== seal.get("event_id")) throw new Error("sealer event_id does not match manifest");
    if (manifest.get("first_seq") !== seal.get("first_seq")) throw new Error("sealer first_seq does not match manifest");
    if (manifest.get("last_seq") !== seal.get("last_seq")) throw new Error("sealer last_seq does not match manifest");
    if (manifest.get("sealed_ts_ns") !== seal.get("sealed_ts_ns")) throw new Error("sealer timestamp does not match manifest");
    if (manifest.get("frame_count") !== seal.get("frame_count")) throw new Error("sealer frame_count does not match manifest");
    if (manifest.get("dropped_frames") !== seal.get("dropped_frames")) throw new Error("sealer dropped_frames does not match manifest");
    if (manifest.get("chain_root") !== seal.get("chain_root")) throw new Error("sealer chain_root does not match manifest");
    if (manifest.get("manifest_mac") !== seal.get("manifest_mac")) throw new Error("sealer manifest_mac does not match manifest");
    const claimed = hexBytes(requireValue(seal, "attestation_mac", "seal.txt"), "seal.attestation_mac");
    if (!attestationMac(manifest, seal, key).equals(claimed)) throw new Error("sealer attestation MAC does not match");
    checks.sealerAttestation = true;
  } catch (error) {
    errors.push(error.message);
  }

  return {
    ok: Object.values(checks).every(Boolean),
    checks,
    errors,
    frameCount: frames.length,
    eventId: manifest.get("event_id"),
  };
}

async function main() {
  const directory = process.argv[2];
  const keyFileIndex = process.argv.indexOf("--key-file");
  const keyFile = keyFileIndex >= 0 ? process.argv[keyFileIndex + 1] : null;
  if (!directory) {
    console.error("usage: node tools/verify-native.mjs <event-dir> --key-file <device.key>");
    process.exit(2);
  }
  let key;
  if (keyFile) key = await readFile(keyFile);
  else if (process.env.BLACKBOX_KEY_HEX) key = Buffer.from(process.env.BLACKBOX_KEY_HEX, "hex");
  else {
    console.error("provide --key-file <device.key> or BLACKBOX_KEY_HEX");
    process.exit(2);
  }
  if (key.length !== HASH_SIZE) {
    console.error("device key must be exactly 32 bytes");
    process.exit(2);
  }
  const [framesBuffer, manifestText, sealText] = await Promise.all([
    readFile(path.join(directory, "frames.bin")),
    readFile(path.join(directory, "manifest.txt"), "utf8"),
    readFile(path.join(directory, "seal.txt"), "utf8"),
  ]);
  const mediaDir = path.join(directory, "media");
  const mediaFiles = {};
  try {
    for (const name of await readdir(mediaDir)) {
      mediaFiles[name] = await readFile(path.join(mediaDir, name));
    }
  } catch {
    /* no media directory is fine for legacy bundles */
  }
  const result = verifyNativeBundle({ framesBuffer, manifestText, sealText, mediaFiles }, key);
  for (const [name, passed] of Object.entries(result.checks)) console.log(`${passed ? "PASS" : "FAIL"}  ${name}`);
  for (const error of result.errors) console.error(`      ${error}`);
  console.log(result.ok ? "NATIVE BUNDLE VERIFIED" : "NATIVE BUNDLE REJECTED");
  process.exit(result.ok ? 0 : 1);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
