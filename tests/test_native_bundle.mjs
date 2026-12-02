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

console.log(`native bundle tests: ok (${verified.frameCount} frames, event ${verified.eventId})`);
