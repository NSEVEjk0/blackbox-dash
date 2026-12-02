import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { verifyBundle } from "../tools/verify-bundle.mjs";
import { verifyBundle as verifyBrowserBundle } from "../web/verifier.js";

const APP_URL = process.env.BLACKBOX_APP_URL || "http://127.0.0.1:8080/";
const CDP_URL = process.env.CHROMIUM_CDP_URL || "http://127.0.0.1:9222";
const SCREENSHOT_DIR = new URL("../build/screenshots/", import.meta.url);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

class CdpClient {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    this.exceptions = [];
    this.logs = [];
    socket.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(`${pending.method}: ${message.error.message}`));
        else pending.resolve(message.result);
        return;
      }
      if (message.method === "Runtime.exceptionThrown") {
        this.exceptions.push(message.params.exceptionDetails?.text || "unknown exception");
      }
      if (message.method === "Log.entryAdded") {
        this.logs.push(`${message.params.entry.level}: ${message.params.entry.text}`);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
}

async function openCdp() {
  const targets = await (await fetch(`${CDP_URL}/json/list`)).json();
  const page = targets.find((target) => target.type === "page");
  if (!page) throw new Error("No Chromium page target is available");
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  const cdp = new CdpClient(socket);
  await Promise.all([
    cdp.send("Page.enable"),
    cdp.send("Runtime.enable"),
    cdp.send("Log.enable"),
  ]);
  return cdp;
}

async function evaluate(cdp, expression) {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  }
  return result.result.value;
}

async function navigate(cdp, url) {
  await cdp.send("Page.navigate", { url });
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const ready = await evaluate(cdp, "document.readyState === 'complete'").catch(() => false);
    if (ready) return;
    await sleep(100);
  }
  throw new Error(`Timed out loading ${url}`);
}

async function waitFor(cdp, expression, timeoutMs = 9000, label = expression) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      if (await evaluate(cdp, expression)) return;
    } catch {
      // Navigation can briefly invalidate the execution context.
    }
    await sleep(120);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function screenshot(cdp, name, width, height, fullPage = false) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 700,
  });
  const result = await cdp.send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: fullPage,
    fromSurface: true,
  });
  await writeFile(new URL(name, SCREENSHOT_DIR), Buffer.from(result.data, "base64"));
}

const cdp = await openCdp();

await navigate(cdp, APP_URL);
await evaluate(cdp, "window.blackboxDash.ready.then(() => true)");
await waitFor(cdp, "blackboxDash.snapshot().ready === true", 8000, "the digital twin to boot");
let snapshot = await evaluate(cdp, "blackboxDash.snapshot()");
assert.equal(snapshot.ready, true, "digital twin did not become ready");
assert.equal(snapshot.drops, 0, "fresh ring reported dropped frames");
assert.ok(
  snapshot.ringCount >= 1800 && snapshot.ringCount <= 1805,
  `pre-roll ring was not primed to 1800 frames (got ${snapshot.ringCount})`,
);
await screenshot(cdp, "01-desktop-boot.png", 1600, 1000);

await evaluate(cdp, "blackboxDash.trigger('traffic')");
await waitFor(
  cdp,
  "!blackboxDash.snapshot().activeEvent && blackboxDash.snapshot().sealed >= 1",
  10000,
  "the traffic-stop bundle to seal",
);
snapshot = await evaluate(cdp, "blackboxDash.snapshot()");
let traffic = snapshot.events.find((event) => event.label === "Traffic-stop witness");
assert.ok(traffic, "traffic-stop event is missing from the vault");
assert.equal(traffic.verified, true, "traffic-stop event did not verify");
assert.equal(traffic.frames, 1950, `expected 1950 traffic-stop frames, got ${traffic.frames}`);
assert.equal(traffic.dropped, 0, "traffic-stop event has a sequence gap");
const bundle = await evaluate(cdp, `blackboxDash.bundle(${traffic.index})`);
const bundleResult = verifyBundle(bundle);
assert.equal(bundleResult.ok, true, `exported browser bundle failed verification: ${bundleResult.errors.join("; ")}`);
const webCryptoResult = await verifyBrowserBundle(bundle);
assert.equal(webCryptoResult.ok, true, `Web Crypto verifier rejected the exported bundle: ${webCryptoResult.errors.join("; ")}`);
assert.equal(bundle.frames.length, 1950, "exported frame count is incomplete");
assert.equal(bundle.frames[0].payload_encoding, "utf-8", "bundle does not include captured payload bytes");
assert.equal(bundle.visual_evidence.length, 1, "trigger visual evidence was not exported");
const visualAttachment = bundle.visual_evidence[0];
const visualFrame = bundle.frames.find((frame) => frame.seq === visualAttachment.seq);
assert.ok(visualFrame, "visual attachment is not bound to an exported frame");
const visualPayload = JSON.parse(visualFrame.payload);
assert.equal(visualPayload.visual_sha256, visualAttachment.sha256, "visual attachment digest is not bound into the signed payload");
assert.equal(visualPayload.visual_bytes, Buffer.from(visualAttachment.data, "base64").length, "visual byte count is not bound into the signed payload");
const tamperedVisualBundle = structuredClone(bundle);
tamperedVisualBundle.visual_evidence[0].data = `${tamperedVisualBundle.visual_evidence[0].data[0] === "A" ? "B" : "A"}${tamperedVisualBundle.visual_evidence[0].data.slice(1)}`;
const tamperedVisualResult = verifyBundle(tamperedVisualBundle);
assert.equal(tamperedVisualResult.ok, false, "Node verifier accepted a mutated visual attachment");
assert.match(tamperedVisualResult.errors.join("; "), /visual attachment digest mismatch/, "Node verifier did not identify the mutated visual attachment");
const tamperedVisualWebResult = await verifyBrowserBundle(tamperedVisualBundle);
assert.equal(tamperedVisualWebResult.ok, false, "Web Crypto verifier accepted a mutated visual attachment");
assert.match(tamperedVisualWebResult.errors.join("; "), /visual attachment digest mismatch/, "Web Crypto verifier did not identify the mutated visual attachment");

const unboundVisualBundle = structuredClone(bundle);
unboundVisualBundle.visual_evidence.push({
  ...unboundVisualBundle.visual_evidence[0],
  seq: bundle.frames[0].seq,
});
const unboundVisualResult = verifyBundle(unboundVisualBundle);
assert.equal(unboundVisualResult.ok, false, "Node verifier accepted an unreferenced visual attachment");
assert.match(unboundVisualResult.errors.join("; "), /not referenced by any signed frame/, "Node verifier did not identify the unreferenced visual attachment");

const missingVisualBundle = structuredClone(bundle);
missingVisualBundle.visual_evidence = [];
const missingVisualResult = verifyBundle(missingVisualBundle);
assert.equal(missingVisualResult.ok, false, "Node verifier accepted a missing visual attachment");
assert.match(missingVisualResult.errors.join("; "), /references a missing visual attachment/, "Node verifier did not identify the missing visual attachment");

const wrongVisualMetadataBundle = structuredClone(bundle);
wrongVisualMetadataBundle.visual_evidence[0].width += 1;
const wrongVisualMetadataWebResult = await verifyBrowserBundle(wrongVisualMetadataBundle);
assert.equal(wrongVisualMetadataWebResult.ok, false, "Web Crypto verifier accepted mismatched visual metadata");
assert.match(wrongVisualMetadataWebResult.errors.join("; "), /visual dimensions do not match/, "Web Crypto verifier did not identify mismatched visual metadata");
await screenshot(cdp, "02-desktop-sealed.png", 1600, 1000);

const beforeKill = await evaluate(cdp, "blackboxDash.snapshot()");
await evaluate(cdp, "blackboxDash.killUi()");
await waitFor(cdp, "blackboxDash.snapshot().uiDown === true", 2000, "the UI to go down");
await sleep(400);
const duringKill = await evaluate(cdp, "blackboxDash.snapshot()");
assert.ok(duringKill.frames > beforeKill.frames, "capture stopped while the UI was down");
await screenshot(cdp, "03-desktop-kill-ui.png", 1600, 1000);
await waitFor(cdp, "blackboxDash.snapshot().uiDown === false", 5000, "HAM to restore the UI");
const afterKill = await evaluate(cdp, "blackboxDash.snapshot()");
assert.equal(afterKill.hamRestarts, 1, "HAM restart was not counted");
assert.equal(afterKill.drops, beforeKill.drops, "UI kill introduced a frame gap");
assert.ok(afterKill.frames > beforeKill.frames, "no frames were captured during the UI outage");

const beforeFlood = await evaluate(cdp, "blackboxDash.snapshot()");
await evaluate(cdp, "blackboxDash.floodCpu()");
await sleep(1200);
const duringFlood = await evaluate(cdp, "blackboxDash.snapshot()");
assert.equal(duringFlood.cpuFlood, true, "CPU flood did not start");
assert.ok(duringFlood.frames > beforeFlood.frames, "capture stopped during CPU flood");
assert.equal(duringFlood.drops, beforeFlood.drops, "CPU flood introduced a frame gap");
await waitFor(cdp, "blackboxDash.snapshot().cpuFlood === false", 9000, "the CPU flood to end");

await evaluate(cdp, "blackboxDash.trigger('impact')");
await waitFor(
  cdp,
  "!blackboxDash.snapshot().activeEvent && blackboxDash.snapshot().events.some((event) => event.label === '4.5G impact' && event.verified)",
  8000,
  "the impact bundle to seal",
);
await evaluate(cdp, "blackboxDash.trigger('panic')");
await waitFor(
  cdp,
  "!blackboxDash.snapshot().activeEvent && blackboxDash.snapshot().events.some((event) => event.label === 'Panic witness' && event.verified)",
  9000,
  "the panic bundle to seal",
);
await evaluate(cdp, "blackboxDash.tamper()");
await sleep(500);
snapshot = await evaluate(cdp, "blackboxDash.snapshot()");
const tamperRecord = snapshot.events.find((event) => event.tamperRejected !== null);
assert.ok(tamperRecord, "tamper probe did not run");
assert.equal(tamperRecord.tamperRejected, true, "tamper probe was not rejected");
const incidentTimelineVisible = await evaluate(cdp, "Boolean(document.querySelector('.incident-timeline'))");
assert.equal(incidentTimelineVisible, true, "sealed event did not expose its incident timeline");
const visualEvidenceVisible = await evaluate(cdp, "Boolean(document.querySelector('.event-visual img'))");
assert.equal(visualEvidenceVisible, true, "sealed event did not expose its trigger-frame visual evidence");
await screenshot(cdp, "04-desktop-tamper.png", 1600, 1000);

await evaluate(cdp, "blackboxDash.reset()");
await waitFor(
  cdp,
  "blackboxDash.snapshot().ringCount >= 1800 && blackboxDash.snapshot().ringCount <= 1805 && blackboxDash.snapshot().sealed === 0",
  8000,
  "the simulation to reset",
);
snapshot = await evaluate(cdp, "blackboxDash.snapshot()");
assert.equal(snapshot.ready, true, "reset left the engine offline");
assert.equal(snapshot.drops, 0, "reset introduced a frame gap");
assert.ok(
  snapshot.ringCount >= 1800 && snapshot.ringCount <= 1805,
  `reset did not rebuild a full pre-roll ring (got ${snapshot.ringCount})`,
);

await evaluate(cdp, "blackboxDash.tour(); true");
await waitFor(cdp, "blackboxDash.snapshot().tourRunning === true", 5000, "the guided proof to start");
await waitFor(
  cdp,
  "blackboxDash.snapshot().tourComplete === true && blackboxDash.snapshot().tourRunning === false",
  50000,
  "the guided proof to complete",
);
snapshot = await evaluate(cdp, "blackboxDash.snapshot()");
assert.ok(snapshot.sealed >= 1, "guided proof did not seal an event");
assert.ok(
  snapshot.events.some((event) => event.tamperRejected === true),
  "guided proof did not complete the mutation challenge",
);
const guidedProofUi = await evaluate(cdp, `({
  panelVisible: !document.getElementById('tourPanel').hidden,
  panelComplete: document.getElementById('tourPanel').classList.contains('is-complete'),
  modalOpen: document.getElementById('evidenceDialog').open,
  timelineVisible: Boolean(document.querySelector('.incident-timeline')),
  title: document.getElementById('tourTitle').textContent
})`);
assert.equal(guidedProofUi.panelVisible, true, "guided proof panel disappeared after completion");
assert.equal(guidedProofUi.panelComplete, true, "guided proof did not show its completed state");
assert.equal(guidedProofUi.modalOpen, true, "guided proof did not open the sealed evidence bundle");
assert.equal(guidedProofUi.timelineVisible, true, "guided proof bundle has no incident timeline");
assert.match(guidedProofUi.title, /Proof complete/, "guided proof did not announce completion");
await screenshot(cdp, "08-desktop-guided-proof.png", 1600, 1000);

await evaluate(cdp, "blackboxDash.reset()");
await waitFor(
  cdp,
  "blackboxDash.snapshot().ringCount >= 1800 && blackboxDash.snapshot().ringCount <= 1805 && blackboxDash.snapshot().sealed === 0",
  8000,
  "the post-proof reset",
);

await cdp.send("Emulation.setDeviceMetricsOverride", {
  width: 390,
  height: 844,
  deviceScaleFactor: 1,
  mobile: true,
});
await navigate(cdp, APP_URL);
await evaluate(cdp, "window.blackboxDash.ready.then(() => true)");
await waitFor(cdp, "blackboxDash.snapshot().ready === true", 8000, "mobile boot");
const mobileOverflow = await evaluate(
  cdp,
  "({scrollWidth: document.documentElement.scrollWidth, innerWidth, demoTop: document.getElementById('demo').offsetTop})",
);
assert.ok(
  mobileOverflow.scrollWidth <= mobileOverflow.innerWidth + 2,
  `mobile layout overflows horizontally: ${mobileOverflow.scrollWidth}px`,
);
await screenshot(cdp, "05-mobile-boot.png", 390, 844);

for (const width of [1280, 1024, 768]) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await navigate(cdp, APP_URL);
  await evaluate(cdp, "window.blackboxDash.ready.then(() => true)");
  await waitFor(cdp, "blackboxDash.snapshot().ready === true", 8000, `${width}px layout`);
  const layout = await evaluate(cdp, `({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth,
    sourceLinks: document.querySelectorAll('a[href="https://github.com/NSEVEjk0/blackbox-dash"]').length,
    releaseLinks: document.querySelectorAll('a[href="https://github.com/NSEVEjk0/blackbox-dash/releases/latest"]').length
  })`);
  assert.ok(layout.scrollWidth <= layout.innerWidth + 2, `${width}px layout overflows horizontally`);
  assert.ok(layout.sourceLinks >= 2, `${width}px layout is missing GitHub source links`);
  assert.ok(layout.releaseLinks >= 2, `${width}px layout is missing release links`);
}

await cdp.send("Emulation.setDeviceMetricsOverride", {
  width: 1440,
  height: 1000,
  deviceScaleFactor: 1,
  mobile: false,
});
await navigate(cdp, new URL("verifier.html", APP_URL).href);
await evaluate(cdp, "document.getElementById('loadCleanSample').click(); true");
await waitFor(
  cdp,
  "document.getElementById('verdict').textContent === 'VERIFIED'",
  6000,
  "the clean sample to verify",
);
let verifierState = await evaluate(cdp, `({
  verdict: document.getElementById('verdict').textContent,
  passes: document.querySelectorAll('.verifier-check.is-pass').length,
  fails: document.querySelectorAll('.verifier-check.is-fail').length
})`);
assert.equal(verifierState.verdict, "VERIFIED");
assert.equal(verifierState.passes, 6, "clean sample did not pass all six checks");
assert.equal(verifierState.fails, 0, "clean sample reported a failed check");
await screenshot(cdp, "06-desktop-verifier-clean.png", 1440, 1000);

await evaluate(cdp, "document.getElementById('loadTamperSample').click(); true");
await waitFor(
  cdp,
  "document.getElementById('verdict').textContent === 'REJECTED'",
  6000,
  "the tampered sample to be rejected",
);
verifierState = await evaluate(cdp, `({
  verdict: document.getElementById('verdict').textContent,
  fails: document.querySelectorAll('.verifier-check.is-fail').length,
  text: document.getElementById('checkList').textContent
})`);
assert.equal(verifierState.verdict, "REJECTED");
assert.ok(verifierState.fails >= 1, "tampered sample had no failed checks");
assert.match(verifierState.text, /Captured payloads/, "verifier did not surface the payload check");
await screenshot(cdp, "07-desktop-verifier-tampered.png", 1440, 1000);

assert.deepEqual(cdp.exceptions, [], `browser exceptions: ${cdp.exceptions.join("; ")}`);
const severeLogs = cdp.logs.filter((entry) => /^(error|warning):/.test(entry) && !entry.includes("favicon"));
assert.deepEqual(severeLogs, [], `browser log errors: ${severeLogs.join("; ")}`);

console.log("browser tests: ok (boot, pre-roll, visual binding, export, kill/HAM, CPU flood, impact, panic, tamper, guided proof, timeline, reset, mobile, responsive, verifier)");
cdp.socket.close();
