import { readFile } from "node:fs/promises";
import { BlackBoxEngine, createEvidenceBundle } from "../web/engine.js";
import { verifyBundle } from "../tools/verify-bundle.mjs";
import { verifyBundle as verifyBundleInBrowser } from "../web/verifier.js";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const bytes = await readFile(new URL("../web/engine.wasm", import.meta.url));
const engine = await BlackBoxEngine.fromBytes(bytes);
engine.init();
const FIXED_NOW_NS = 1790000000000000000n;
engine.e.bb_set_event_id_base(4774453532210233345n);

function feed(start, count) {
  for (let i = 0; i < count; i += 1) {
    const seq = start + i;
    const tsNs = FIXED_NOW_NS + BigInt(seq) * 33_333_333n;
    engine.ingestFrame({
      seq,
      tsNs,
      payload: JSON.stringify({ seq, adr: 61.4, g: 0.03, camera: "front" }),
      latencyUs: 650 + (i % 17),
    });
  }
}

feed(1, 100);
const eventIndex = engine.trigger(1, FIXED_NOW_NS, 30, 10, "WASM impact test");
assert(eventIndex >= 0, "event trigger failed");
assert(engine.event(eventIndex).state === 0, "event should be sealing");
feed(101, 10);

const event = engine.event(eventIndex);
assert(event.state === 1, "event did not seal");
assert(event.verified === true, "sealed event did not verify");
assert(event.frameCount === 40, `expected 40 frames, got ${event.frameCount}`);
assert(event.droppedFrames === 0, "unexpected sequence gap");

const bundle = createEvidenceBundle(engine, eventIndex);
const verified = verifyBundle(bundle);
assert(verified.ok, `independent bundle verifier failed: ${verified.errors.join("; ")}`);
const browserVerified = await verifyBundleInBrowser(bundle);
assert(
  browserVerified.ok,
  `browser Web Crypto verifier failed: ${browserVerified.errors.join("; ")}`,
);
assert(
  JSON.stringify(verified.checks) === JSON.stringify(browserVerified.checks),
  "Node and browser verifiers disagreed on the same bundle",
);

const tampered = structuredClone(bundle);
tampered.frames[12].sha256 = tampered.frames[12].sha256.replace(/^./, (value) => (value === "0" ? "1" : "0"));
const rejected = verifyBundle(tampered);
assert(!rejected.ok, "independent verifier accepted a mutated frame");
assert(rejected.checks.frameChain === false, "verifier did not report the broken frame chain");

const payloadTampered = structuredClone(bundle);
payloadTampered.frames[7].payload = payloadTampered.frames[7].payload.replace("61.4", "99.9");
const payloadRejected = await verifyBundleInBrowser(payloadTampered);
assert(!payloadRejected.ok, "browser verifier accepted modified captured payload bytes");
assert(payloadRejected.checks.payloadDigests === false, "browser verifier did not report the payload mismatch");

const stats = engine.stats();
assert(stats.framesDropped === 0, "WASM core reported dropped frames");
assert(engine.verify(eventIndex) === true, "mutation test changed the resident evidence");

console.log(`wasm tests: ok (${event.frameCount} frames, root ${event.root.slice(0, 12)}…)`);
