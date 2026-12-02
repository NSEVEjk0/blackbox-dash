import { DEMO_KEY_TEXT, verifyBundle } from "./verifier.js";

const $ = (id) => document.getElementById(id);
const ui = {
  dropZone: $("dropZone"),
  fileInput: $("fileInput"),
  fileState: $("fileState"),
  keyInput: $("keyInput"),
  verifyButton: $("verifyButton"),
  error: $("verifierError"),
  resultTitle: $("resultTitle"),
  verdict: $("verdict"),
  summary: $("resultSummary"),
  checks: $("checkList"),
  details: $("resultDetails"),
  meta: $("resultMeta"),
  cleanSample: $("loadCleanSample"),
  tamperSample: $("loadTamperSample"),
};

const CHECK_LABELS = {
  format: ["Bundle schema", "The document identifies itself as a supported BlackBox evidence bundle."],
  sequenceMetadata: ["Sequence window", "Frame order, count, dropped-frame accounting, and byte totals agree with the event header."],
  payloadDigests: ["Captured payloads + visuals", "Every exported payload hashes to its committed digest; any bound trigger image is re-hashed and matched to the signed frame."],
  frameChain: ["Frame MAC chain", "Each sequence/timestamp/size/latency record and its payload digest carries a valid HMAC link."],
  eventRoot: ["Event root", "Re-walking the selected frame window reproduces the stored final chain root."],
  manifestMac: ["Manifest MAC", "The authenticated event metadata, label, root, and initial chain produce the stored manifest MAC."],
};

let bundle = null;
let fileName = "";

function setError(message = "") {
  ui.error.hidden = !message;
  ui.error.textContent = message;
}

function keyBytes() {
  const value = ui.keyInput.value.trim();
  if (/^[0-9a-f]{64}$/i.test(value)) {
    const bytes = new Uint8Array(32);
    for (let index = 0; index < 32; index += 1) bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
    return bytes;
  }
  return new TextEncoder().encode(value);
}

async function acceptPayload(payload, name) {
  setError("");
  try {
    const parsed = typeof payload === "string" ? JSON.parse(payload) : payload;
    if (!parsed || typeof parsed !== "object" || !parsed.event || !Array.isArray(parsed.frames)) {
      throw new Error("This JSON does not contain a BlackBox event and frame array.");
    }
    bundle = parsed;
    fileName = name;
    ui.fileState.textContent = `${parsed.frames.length} frames`;
    ui.fileInput.value = "";
    ui.verifyButton.disabled = false;
    ui.resultTitle.textContent = "Bundle loaded.";
    ui.verdict.textContent = "READY";
    ui.verdict.className = "verifier-verdict is-ready";
    ui.summary.innerHTML = `<strong>${escapeHtml(parsed.event.label || "Unlabelled event")}</strong><p>${parsed.frames.length.toLocaleString()} frames · event ${escapeHtml(parsed.event.id || "unknown")} · ${escapeHtml(name)}</p>`;
    ui.checks.replaceChildren();
    ui.details.hidden = true;
  } catch (error) {
    bundle = null;
    ui.verifyButton.disabled = true;
    setError(error.message);
    ui.fileState.textContent = "No file";
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function readFile(file) {
  if (!file) return;
  try {
    await acceptPayload(await file.text(), file.name);
  } catch (error) {
    setError(`Cannot read file: ${error.message}`);
  }
}

function renderResult(result) {
  ui.resultTitle.textContent = result.ok ? "Evidence verified." : "Evidence rejected.";
  ui.verdict.textContent = result.ok ? "VERIFIED" : "REJECTED";
  ui.verdict.className = `verifier-verdict ${result.ok ? "is-valid" : "is-invalid"}`;
  ui.summary.innerHTML = result.ok
    ? `<strong>${result.verifiedFrames.toLocaleString()} frames<br>${result.verifiedPayloads.toLocaleString()} payloads<br>one intact chain.</strong><p>The supplied key reproduces every committed digest and signature in this bundle.</p>`
    : `<strong>At least one check failed.</strong><p>The bundle was not accepted. See the failing checks and diagnostics below.</p>${result.errors.length ? `<ul>${result.errors.map((error) => `<li>${escapeHtml(error)}</li>`).join("")}</ul>` : ""}`;
  ui.checks.innerHTML = Object.entries(CHECK_LABELS).map(([name, [label, description]]) => {
    const passed = result.checks[name] === true;
    return `<div class="verifier-check ${passed ? "is-pass" : "is-fail"}"><span>${passed ? "PASS" : "FAIL"}</span><div><strong>${label}</strong><small>${description}</small></div></div>`;
  }).join("");
  ui.details.hidden = false;
  ui.meta.textContent = JSON.stringify({
    file: fileName,
    format: bundle.format,
    key: /^[0-9a-f]{64}$/i.test(ui.keyInput.value.trim()) ? "64-byte hex key supplied locally" : "public browser-twin demo key",
    event: {
      id: bundle.event.id,
      label: bundle.event.label,
      type: bundle.event.type,
      frames: bundle.event.frame_count,
      dropped: bundle.event.dropped_frames,
      root: bundle.event.chain_root,
      manifest_mac: bundle.event.manifest_mac,
    },
    checks: result.checks,
    errors: result.errors,
  }, null, 2);
}

async function runVerification() {
  if (!bundle) return;
  setError("");
  const key = keyBytes();
  if (key.length !== 32) {
    setError("The verification key must be exactly 32 bytes, or 64 hexadecimal characters.");
    return;
  }
  ui.verifyButton.disabled = true;
  ui.verdict.textContent = "CHECKING";
  ui.verdict.className = "verifier-verdict";
  try {
    renderResult(await verifyBundle(bundle, key));
  } catch (error) {
    setError(`Verification failed to run: ${error.message}`);
    ui.verdict.textContent = "ERROR";
    ui.verdict.className = "verifier-verdict is-invalid";
  } finally {
    ui.verifyButton.disabled = false;
  }
}

async function loadSample(kind) {
  setError("");
  try {
    const response = await fetch(`samples/${kind}.json`, { cache: "no-store" });
    if (!response.ok) throw new Error(`Sample is unavailable (${response.status})`);
    await acceptPayload(await response.text(), `${kind} sample`);
    ui.keyInput.value = DEMO_KEY_TEXT;
    await runVerification();
  } catch (error) {
    setError(error.message);
  }
}

for (const eventName of ["dragenter", "dragover"]) {
  ui.dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    ui.dropZone.classList.add("is-dragging");
  });
}
for (const eventName of ["dragleave", "drop"]) {
  ui.dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    ui.dropZone.classList.remove("is-dragging");
  });
}
ui.dropZone.addEventListener("drop", (event) => readFile(event.dataTransfer.files[0]));
ui.fileInput.addEventListener("change", () => readFile(ui.fileInput.files[0]));
ui.verifyButton.addEventListener("click", runVerification);
ui.cleanSample.addEventListener("click", () => loadSample("clean"));
ui.tamperSample.addEventListener("click", () => loadSample("tampered"));
