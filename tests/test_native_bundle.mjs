import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { verifyNativeBundle } from "../tools/verify-native.mjs";

const eventDir = process.argv[2];
if (!eventDir) throw new Error("usage: node tests/test_native_bundle.mjs <event-dir>");

const key = Buffer.from("BBD1/QNX/EVIDENCE/2026-12-02/DEM", "ascii");
const [framesBuffer, manifestText, sealText] = await Promise.all([
  readFile(path.join(eventDir, "frames.bin")),
  readFile(path.join(eventDir, "manifest.txt"), "utf8"),
  readFile(path.join(eventDir, "seal.txt"), "utf8"),
]);

const verified = verifyNativeBundle({ framesBuffer, manifestText, sealText }, key);
assert.equal(verified.ok, true, verified.errors.join("; "));
assert.equal(verified.frameCount, 35);

const badFrames = Buffer.from(framesBuffer);
badFrames[120 * 7 + 100] ^= 0x01;
const badFrameResult = verifyNativeBundle({ framesBuffer: badFrames, manifestText, sealText }, key);
assert.equal(badFrameResult.ok, false);
assert.equal(badFrameResult.checks.frameChain, false);

const badManifest = manifestText.replace("Traffic-stop fixture", "Traffic-stop altered");
const badManifestResult = verifyNativeBundle({
  framesBuffer,
  manifestText: badManifest,
  sealText,
}, key);
assert.equal(badManifestResult.ok, false);
assert.equal(badManifestResult.checks.manifestMac, false);

const badSeal = sealText.replace(/attestation_mac=[0-9a-f]{64}/, `attestation_mac=${"0".repeat(64)}`);
const badSealResult = verifyNativeBundle({ framesBuffer, manifestText, sealText: badSeal }, key);
assert.equal(badSealResult.ok, false);
assert.equal(badSealResult.checks.sealerAttestation, false);

const triggerBeforeWindow = manifestText.replace(/trigger_ts_ns=\d+/, "trigger_ts_ns=1");
const triggerBeforeWindowResult = verifyNativeBundle({
  framesBuffer,
  manifestText: triggerBeforeWindow,
  sealText,
}, key);
assert.equal(triggerBeforeWindowResult.ok, false);
assert.equal(triggerBeforeWindowResult.checks.sequenceMetadata, false);
assert.match(triggerBeforeWindowResult.errors.join("; "), /trigger timestamp precedes the first retained frame/);

const sealedBeforeTrigger = manifestText.replace(/sealed_ts_ns=\d+/, "sealed_ts_ns=1");
const sealedBeforeTriggerResult = verifyNativeBundle({
  framesBuffer,
  manifestText: sealedBeforeTrigger,
  sealText,
}, key);
assert.equal(sealedBeforeTriggerResult.ok, false);
assert.equal(sealedBeforeTriggerResult.checks.sequenceMetadata, false);
assert.match(sealedBeforeTriggerResult.errors.join("; "), /sealed timestamp precedes the trigger/);

const repeatedTimestamps = Buffer.from(framesBuffer);
repeatedTimestamps.copy(repeatedTimestamps, 120 * 7 + 8, 120 * 6 + 8, 120 * 6 + 16);
const repeatedTimestampsResult = verifyNativeBundle({
  framesBuffer: repeatedTimestamps,
  manifestText,
  sealText,
}, key);
assert.equal(repeatedTimestampsResult.ok, false);
assert.equal(repeatedTimestampsResult.checks.sequenceMetadata, false);
assert.match(repeatedTimestampsResult.errors.join("; "), /frame timestamps are not strictly increasing/);

console.log(`native bundle tests: ok (${verified.frameCount} frames, event ${verified.eventId})`);
