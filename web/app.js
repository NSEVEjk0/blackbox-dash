import { BlackBoxEngine, createEvidenceBundle } from "./engine.js";

const FRAME_RATE = 30;
const FRAME_INTERVAL_MS = 1000 / FRAME_RATE;
const FRAME_NS = Math.round(1_000_000_000 / FRAME_RATE);
const RING_CAPACITY = 3000;
const PRELOAD_FRAMES = 1800;
const MAX_EVENT_CARDS = 4;

const EVENTS = {
  impact: {
    type: 1,
    preFrames: 900,
    postFrames: 90,
    label: "4.5G impact",
    short: "IMPACT",
    tag: "4.5 G",
    note: "PRE-ROLL SECURED",
    mode: "impact",
    className: "impact",
  },
  traffic: {
    type: 3,
    preFrames: 1800,
    postFrames: 150,
    label: "Traffic-stop witness",
    short: "TRAFFIC STOP",
    tag: "WITNESS",
    note: "60S PRE-ROLL LOCKED",
    mode: "traffic",
    className: "stop",
  },
  panic: {
    type: 2,
    preFrames: 1800,
    postFrames: 90,
    label: "Panic witness",
    short: "PANIC KEY",
    tag: "WITNESS",
    note: "60S PRE-ROLL LOCKED",
    mode: "panic",
    className: "panic",
  },
  tamper: {
    type: 0,
    preFrames: 900,
    postFrames: 0,
    label: "Integrity baseline",
    short: "INTEGRITY TEST",
    tag: "TEST",
    note: "MUTATION PROBE READY",
    mode: "panic",
    className: "panic",
  },
};

const EVENT_NAMES = ["manual", "impact", "panic", "traffic-stop"];

const $ = (id) => document.getElementById(id);

const ui = {
  cameraCard: $("cameraCard"),
  cameraStage: $("cameraStage"),
  canvas: $("dashcam"),
  bootOverlay: $("bootOverlay"),
  metricState: $("metricState"),
  metricStateText: $("metricStateText"),
  metricFrames: $("metricFrames"),
  metricDrops: $("metricDrops"),
  metricRing: $("metricRing"),
  metricLatency: $("metricLatency"),
  metricSealed: $("metricSealed"),
  recordClock: $("recordClock"),
  feedSeq: $("feedSeq"),
  feedUtc: $("feedUtc"),
  feedSpeed: $("feedSpeed"),
  feedG: $("feedG"),
  feedHeading: $("feedHeading"),
  feedLatency: $("feedLatency"),
  sceneTag: $("sceneTag"),
  sceneTagLabel: $("sceneTagLabel"),
  sceneTagValue: $("sceneTagValue"),
  sceneTagNote: $("sceneTagNote"),
  impactFlash: $("impactFlash"),
  uiDeadOverlay: $("uiDeadOverlay"),
  hamRestartText: $("hamRestartText"),
  ringSeconds: $("ringSeconds"),
  ringFrames: $("ringFrames"),
  ringTrack: $("ringTrack"),
  chainHead: $("chainHead"),
  schedulerLoad: $("schedulerLoad"),
  schedulerNote: $("schedulerNote"),
  sabotageStatus: $("sabotageStatus"),
  eventList: $("eventList"),
  eventLog: $("eventLog"),
  vaultCount: $("vaultCount"),
  dashboardPid: $("dashboardPid"),
  uiPidShort: $("uiPidShort"),
  uiNodeState: $("uiNodeState"),
  hamRestartCount: $("hamRestartCount"),
  procDashboard: $("procDashboard"),
  procHam: $("procHam"),
  procCapture: $("procCapture"),
  procRecorder: $("procRecorder"),
  procSealer: $("procSealer"),
  panicButton: $("panicButton"),
  resetButton: $("resetButton"),
  aboutButton: $("aboutButton"),
  tourButton: $("tourButton"),
  tourPanel: $("tourPanel"),
  tourCount: $("tourCount"),
  tourProgress: $("tourProgress"),
  tourStep: $("tourStep"),
  tourTitle: $("tourTitle"),
  tourText: $("tourText"),
  tourStopButton: $("tourStopButton"),
  evidenceDialog: $("evidenceDialog"),
  dialogKicker: $("dialogKicker"),
  dialogTitle: $("dialogTitle"),
  dialogBody: $("dialogBody"),
  dialogClose: $("dialogClose"),
};

const state = {
  engine: null,
  ready: false,
  running: false,
  seq: 0,
  simNs: 0n,
  simStartedAt: 0,
  frameTimer: null,
  statsEvery: 0,
  events: new Map(),
  activeEvent: null,
  nextRecordOrder: 1,
  uiDown: false,
  uiPid: 4312,
  hamRestarts: 0,
  cpuFlood: false,
  cpuTimer: null,
  cpuStartedAt: 0,
  cpuStartFrames: 0,
  uiRestartTimer: null,
  uiRespawnTimer: null,
  stressCycles: 0,
  sceneMode: "drive",
  impactStartedAt: 0,
  impactPeak: 0,
  lastLatencyUs: 720,
  maxLatencyUs: 0,
  chain: "0".repeat(64),
  lastStats: null,
  dialogIndex: null,
  logs: [],
  tamperAttempts: 0,
  lastSealedAt: 0,
  resetting: false,
  session: 0,
  tourRunning: false,
  tourComplete: false,
  tourToken: 0,
  triggerPending: false,
  webcam: null,
  webcamError: null,
};

const fmtInt = new Intl.NumberFormat("en-US");

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
function shortHex(value, head = 12, tail = 8) {
  if (!value) return "";
  if (value.length <= head + tail + 3) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

function fmtClock(seconds) {
  const safe = Math.max(0, seconds);
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${secs.toFixed(1).padStart(4, "0")}`;
}

function fmtDuration(frames) {
  const seconds = frames / FRAME_RATE;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)}s`;
  return `${Math.floor(seconds / 60)}m ${String(Math.round(seconds % 60)).padStart(2, "0")}s`;
}

function nowLabel() {
  return new Date().toISOString().slice(11, 19);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function addLog(tag, message, tone = "info") {
  state.logs.push({ time: nowLabel(), tag, message, tone });
  if (state.logs.length > 40) state.logs.shift();

  const row = document.createElement("div");
  row.className = `log-row ${tone}`;
  const time = document.createElement("span");
  time.className = "log-time";
  time.textContent = state.logs[state.logs.length - 1].time;
  const copy = document.createElement("span");
  copy.className = "log-message";
  const badge = document.createElement("b");
  badge.textContent = `${tag} `;
  copy.append(badge, document.createTextNode(message));
  row.append(time, copy);
  ui.eventLog.append(row);

  while (ui.eventLog.children.length > 14) ui.eventLog.firstElementChild?.remove();
  ui.eventLog.scrollTop = ui.eventLog.scrollHeight;
}

function setStatus(message, tone = "ok") {
  ui.sabotageStatus.classList.toggle("is-warning", tone === "warn");
  ui.sabotageStatus.classList.toggle("is-alert", tone === "alert");
  const text = ui.sabotageStatus.lastElementChild;
  if (text) text.textContent = message;
}

function setCaptureState(label, tone = "ok") {
  ui.metricStateText.textContent = label;
  ui.metricState.style.color = tone === "alert" ? "var(--red)" : tone === "warn" ? "var(--amber)" : "";
  ui.metricState.querySelector(".record-dot").style.background = tone === "alert" ? "var(--red)" : tone === "warn" ? "var(--amber)" : "";
}

function seedRing() {
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < 100; i += 1) {
    const segment = document.createElement("i");
    segment.className = "ring-segment";
    fragment.append(segment);
  }
  ui.ringTrack.replaceChildren(fragment);
}

function updateRing(stats, eventDetail = null) {
  const segments = ui.ringTrack.children;
  const used = Math.round((stats.ringCount / RING_CAPACITY) * segments.length);
  const eventFrames = eventDetail?.frameCount || 0;
  const eventSegments = Math.min(used, Math.round((eventFrames / RING_CAPACITY) * segments.length));
  for (let i = 0; i < segments.length; i += 1) {
    const segment = segments[i];
    segment.className = "ring-segment";
    if (i < used - eventSegments || (i < used && eventSegments === 0)) segment.classList.add("is-hot");
    if (i >= used - eventSegments && i < used && eventSegments > 0) {
      segment.classList.add(eventDetail?.state === 1 ? "is-sealed" : "is-evidence");
    }
  }
}

function refreshActionButtons() {
  const sealing = Boolean(state.activeEvent);
  document.querySelectorAll("[data-action]").forEach((button) => {
    const action = button.dataset.action;
    let disabled = !state.ready || state.tourRunning || state.triggerPending;
    if (action === "kill-ui") disabled ||= state.uiDown;
    if (action === "cpu-flood") disabled ||= state.cpuFlood || state.uiDown;
    if (["impact", "traffic-stop"].includes(action)) disabled ||= sealing || state.uiDown;
    button.disabled = disabled;
    button.setAttribute("aria-disabled", String(disabled));
  });
  ui.panicButton.disabled = !state.ready || sealing || state.uiDown || state.tourRunning || state.triggerPending;
  ui.tourButton.disabled = !state.ready || state.tourRunning || state.resetting;
  ui.tourStopButton.disabled = !state.tourRunning;
}

function currentSpeed(now = performance.now()) {
  const t = now / 1000;
  if (state.sceneMode === "impact" && state.impactStartedAt) {
    const elapsed = (now - state.impactStartedAt) / 1000;
    return Math.max(0, 62 - elapsed * 12.5);
  }
  if (state.sceneMode === "traffic") return 18 + Math.sin(t * 1.7) * 1.4;
  if (state.sceneMode === "panic") return 43 + Math.sin(t * 1.2) * 2.2;
  return 60.5 + Math.sin(t * 0.72) * 2.3 + Math.sin(t * 2.1) * 0.55;
}

function currentG(now = performance.now()) {
  if (state.sceneMode === "impact" && state.impactStartedAt) {
    const elapsed = (now - state.impactStartedAt) / 1000;
    if (elapsed < 1.1) return Math.max(0.05, 4.5 * (1 - elapsed / 1.1));
  }
  const shake = Math.sin(now / 137) * 0.012;
  return Math.max(0.005, (state.sceneMode === "traffic" ? 0.012 : 0.026) + shake);
}

function frameTelemetry(seq, tsNs) {
  const now = performance.now();
  const speed = currentSpeed(now);
  const g = currentG(now);
  const wobble = Math.sin(seq / 31) * 0.22;
  return {
    v: 1,
    seq,
    t_ms: Number(tsNs / 1_000_000n),
    speed_kph: Number(speed.toFixed(1)),
    gx: Number((g + wobble * 0.05).toFixed(3)),
    gy: Number(Math.abs(wobble).toFixed(3)),
    gz: 0.998,
    lat: Number((37.7749 + Math.sin(seq / 500) * 0.0018).toFixed(6)),
    lon: Number((-122.4194 + Math.cos(seq / 610) * 0.0022).toFixed(6)),
    heading: 47,
    audio_level: Number((0.22 + Math.abs(wobble) * 0.05).toFixed(3)),
    camera: "front-1080p",
  };
}

function buildFramePayload(seq, tsNs) {
  return JSON.stringify(frameTelemetry(seq, tsNs));
}

function bytesToHex(bytes) {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
}

async function captureTriggerVisual() {
  if (!globalThis.crypto?.subtle || ui.canvas.width === 0 || ui.canvas.height === 0) return null;
  const width = 640;
  const height = 360;
  const snapshot = document.createElement("canvas");
  snapshot.width = width;
  snapshot.height = height;
  const context = snapshot.getContext("2d", { alpha: false });
  if (!context) return null;
  context.drawImage(ui.canvas, 0, 0, width, height);
  const dataUrl = snapshot.toDataURL("image/jpeg", 0.74);
  const separator = dataUrl.indexOf(",");
  if (separator < 0) return null;
  const data = dataUrl.slice(separator + 1);
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return {
    mime: "image/jpeg",
    width,
    height,
    data,
    bytes: bytes.length,
    sha256: bytesToHex(digest),
  };
}

function ingestVisualAnchor(visual) {
  const previousSeq = state.seq;
  const previousSimNs = state.simNs;
  state.seq += 1;
  state.simNs += BigInt(FRAME_NS);
  state.lastLatencyUs = nextLatencyUs();
  const payload = JSON.stringify({
    ...frameTelemetry(state.seq, state.simNs),
    visual_sha256: visual.sha256,
    visual_mime: visual.mime,
    visual_width: visual.width,
    visual_height: visual.height,
    visual_bytes: visual.bytes,
  });
  try {
    state.engine.ingestFrame({
      seq: state.seq,
      tsNs: state.simNs,
      payload,
      latencyUs: state.lastLatencyUs,
    });
  } catch (error) {
    state.seq = previousSeq;
    state.simNs = previousSimNs;
    throw error;
  }
  state.engine.addVisual(state.seq, visual);
  return state.seq;
}

function nextLatencyUs() {
  let latency = randomBetween(620, 790);
  if (state.cpuFlood) latency += randomBetween(140, 260);
  if (state.uiDown) latency += randomBetween(10, 40);
  return Math.round(latency);
}

function primeRing() {
  const nowMs = Date.now();
  state.simNs = BigInt(nowMs) * 1_000_000n;
  const startNs = state.simNs - BigInt(PRELOAD_FRAMES * FRAME_NS);
  for (let i = 1; i <= PRELOAD_FRAMES; i += 1) {
    const tsNs = startNs + BigInt(i * FRAME_NS);
    state.engine.ingestFrame({
      seq: i,
      tsNs,
      payload: buildFramePayload(i, tsNs),
      latencyUs: Math.round(randomBetween(560, 760)),
    });
  }
  state.seq = PRELOAD_FRAMES;
  state.simStartedAt = performance.now() - PRELOAD_FRAMES * FRAME_INTERVAL_MS;
}

function updateFeed() {
  const now = performance.now();
  ui.recordClock.textContent = fmtClock(state.seq / FRAME_RATE);
  ui.feedSeq.textContent = String(state.seq).padStart(6, "0");
  ui.feedUtc.textContent = new Date().toISOString().slice(11, 19);
  ui.feedSpeed.textContent = String(Math.max(0, Math.round(currentSpeed(now))));
  ui.feedG.textContent = `${currentG(now).toFixed(2)} g`;
  if (state.webcam && state.webcam.readyState >= 2)
    ui.feedHeading.textContent = "WEBCAM LIVE";
  else
    ui.feedHeading.textContent = state.sceneMode === "traffic" ? "SHOULDER 023°" : "NE 047°";
  ui.feedLatency.textContent = `${(state.lastLatencyUs / 1000).toFixed(2)} ms`;
}

function updateStats() {
  if (!state.engine || !state.ready) return;
  const stats = state.engine.stats();
  const active = state.activeEvent ? state.engine.event(state.activeEvent.index) : null;
  state.lastStats = stats;
  state.chain = stats.chain;
  state.maxLatencyUs = Math.max(state.maxLatencyUs, stats.maxLatencyUs);

  ui.metricFrames.textContent = fmtInt.format(stats.framesIngested);
  ui.metricDrops.textContent = fmtInt.format(stats.framesDropped);
  ui.metricDrops.style.color = stats.framesDropped > 0 ? "var(--red)" : "";
  ui.metricRing.innerHTML = `${(stats.ringCount / FRAME_RATE).toFixed(1)}s <small>/ 100s</small>`;
  ui.metricLatency.innerHTML = `${(stats.maxLatencyUs / 1000).toFixed(2)}ms <small>emulated</small>`;
  ui.metricSealed.innerHTML = `${fmtInt.format(stats.eventsSealed)} <small>/ 4 slots</small>`;
  ui.ringSeconds.textContent = String(Math.min(100, Math.round(stats.ringCount / FRAME_RATE)));
  ui.ringFrames.textContent = fmtInt.format(stats.ringCount);
  ui.chainHead.textContent = stats.chain;
  updateRing(stats, active);

  if (active && active.state === 0) {
    const captured = Math.max(0, active.frameCount - active.preFrames);
    const config = state.activeEvent.config;
    const total = Math.max(1, config.postFrames);
    const percent = Math.min(100, (captured / total) * 100);
    ui.sceneTagNote.textContent = `SEALING ${Math.floor(percent)}% · ${fmtDuration(active.frameCount)}`;
  }
}

function captureTick() {
  if (!state.ready || !state.running || state.resetting) return;
  state.seq += 1;
  state.simNs += BigInt(FRAME_NS);
  state.lastLatencyUs = nextLatencyUs();

  try {
    state.engine.ingestFrame({
      seq: state.seq,
      tsNs: state.simNs,
      payload: buildFramePayload(state.seq, state.simNs),
      latencyUs: state.lastLatencyUs,
    });
  } catch (error) {
    state.running = false;
    setCaptureState("Engine fault", "alert");
    setStatus(`Evidence engine rejected a frame: ${error.message}`, "alert");
    addLog("CORE", error.message, "alert");
    return;
  }

  state.statsEvery += 1;
  if (state.statsEvery % 3 === 0) updateFeed();
  if (state.statsEvery % 5 === 0) {
    updateStats();
    if (state.activeEvent) advanceActiveEvent();
  }
  if (state.cpuFlood) {
    state.stressCycles += 1;
    const load = 96 + (state.stressCycles % 7) * 0.5;
    ui.schedulerLoad.textContent = `${load.toFixed(1)}%`;
  }
}

function startCaptureLoop() {
  clearInterval(state.frameTimer);
  state.frameTimer = setInterval(captureTick, FRAME_INTERVAL_MS);
}

function clearSimulationTimers() {
  clearInterval(state.frameTimer);
  clearTimeout(state.cpuTimer);
  clearTimeout(state.uiRestartTimer);
  clearTimeout(state.uiRespawnTimer);
  state.frameTimer = null;
  state.cpuTimer = null;
  state.uiRestartTimer = null;
  state.uiRespawnTimer = null;
}

async function resetSimulation() {
  if (!state.engine || state.resetting) return;
  if (state.tourRunning) stopGuidedTour("Guided proof stopped because the simulation was reset.");
  state.resetting = true;
  state.running = false;
  state.session += 1;
  clearSimulationTimers();

  state.events.clear();
  state.activeEvent = null;
  state.nextRecordOrder = 1;
  state.uiDown = false;
  state.cpuFlood = false;
  state.hamRestarts = 0;
  state.sceneMode = "drive";
  state.impactStartedAt = 0;
  state.impactPeak = 0;
  state.lastLatencyUs = 720;
  state.maxLatencyUs = 0;
  state.tamperAttempts = 0;
  state.lastSealedAt = 0;
  state.dialogIndex = null;
  state.tourComplete = false;
  state.logs = [];
  state.uiPid = 4312;
  state.seq = 0;
  ui.eventLog.replaceChildren();
  ui.eventList.replaceChildren();
  ui.cameraCard.classList.remove("ui-down", "stress-mode", "sealed-mode", "impact-mode", "traffic-mode", "panic-mode");
  document.body.classList.remove("app-cpu-flood");
  ui.schedulerLoad.textContent = "08%";
  ui.schedulerNote.textContent = "UI load cannot preempt the recorder";
  ui.procDashboard.classList.remove("is-dead", "is-restarting");
  ui.uiNodeState.textContent = "alive";
  ui.hamRestartCount.textContent = "0 restarts";
  ui.dashboardPid.textContent = `pid ${state.uiPid}`;
  ui.uiPidShort.textContent = String(state.uiPid);
  ui.sceneTag.hidden = true;
  ui.hamRestartText.textContent = "HAM conddeath rule fired · restarting";
  ui.tourPanel.hidden = true;
  ui.tourPanel.classList.remove("is-running", "is-complete");
  if (ui.evidenceDialog.open) ui.evidenceDialog.close();

  state.engine.reset();
  primeRing();
  state.ready = true;
  state.running = true;
  state.simStartedAt = performance.now();
  ui.bootOverlay.classList.add("is-hidden");
  setCaptureState("Recording");
  setStatus("All systems nominal. Evidence path is recording.");
  addLog("CORE", "WASM evidence engine online · 60s pre-roll primed", "ok");
  addLog("IPC", "Synthetic capture → C ring → rolling hash chain", "info");
  addLog("HAM", "Dashboard supervision armed · CONDDEATH → restart", "warn");
  addLog("REC", "30 fps capture active · 0 dropped frames", "ok");
  updateFeed();
  updateStats();
  renderEvidenceVault();
  refreshActionButtons();
  state.resetting = false;
  startCaptureLoop();
}

async function boot() {
  seedRing();
  initRenderer();
  initWebcam();
  addLog("BOOT", "Loading compiled evidence core from engine.wasm", "info");
  try {
    state.engine = await BlackBoxEngine.load("./engine.wasm");
    state.engine.init();
    await resetSimulation();
  } catch (error) {
    console.error(error);
    state.ready = false;
    setCaptureState("Engine offline", "alert");
    ui.bootOverlay.classList.add("is-error");
    ui.bootOverlay.querySelector("strong").textContent = "EVIDENCE ENGINE FAILED";
    ui.bootOverlay.querySelector("small").textContent = error.message;
    ui.bootOverlay.querySelector(".boot-bar").style.display = "none";
    setStatus("The browser evidence engine could not start. Check the WASM asset and console.", "alert");
    addLog("CORE", error.message, "alert");
  }
}

function applyScene(config) {
  ui.cameraCard.classList.remove("impact-mode", "traffic-mode", "panic-mode", "sealed-mode");
  if (config.mode && config.mode !== "drive") ui.cameraCard.classList.add(`${config.mode}-mode`);
  ui.sceneTag.hidden = false;
  ui.sceneTagLabel.textContent = config.short;
  ui.sceneTagValue.textContent = config.tag;
  ui.sceneTagNote.textContent = config.note;
  state.sceneMode = config.mode || "drive";
  if (config.mode === "impact") {
    state.impactStartedAt = performance.now();
    state.impactPeak = 4.5;
  }
}

function clearSceneAfter(record) {
  setTimeout(() => {
    if (state.activeEvent || state.events.get(record.index) !== record) return;
    ui.sceneTag.hidden = true;
    ui.cameraCard.classList.remove("impact-mode", "traffic-mode", "panic-mode", "sealed-mode");
    state.sceneMode = "drive";
    state.impactStartedAt = 0;
  }, 5500);
}

async function triggerEvent(kind) {
  if (!state.ready) {
    setStatus("The evidence engine is still starting.", "warn");
    return null;
  }
  if (state.activeEvent || state.triggerPending) {
    setStatus("An event is already sealing. Let the post-roll finish, then inject another fault.", "warn");
    addLog("EVENT", "Trigger ignored while another trigger is being prepared or sealed", "warn");
    return null;
  }

  const config = EVENTS[kind];
  if (!config) return null;
  state.triggerPending = true;
  refreshActionButtons();

  let index = -1;
  try {
    let visual = null;
    try {
      visual = await captureTriggerVisual();
      if (visual) {
        const anchorSeq = ingestVisualAnchor(visual);
        addLog("VISUAL", `Trigger frame captured · seq ${anchorSeq} · SHA-256 ${shortHex(visual.sha256, 10, 6)}`, "info");
      }
    } catch (error) {
      addLog("VISUAL", `Trigger-frame attachment skipped: ${error.message}`, "warn");
    }

    if (!state.ready || state.activeEvent) return null;
    index = state.engine.trigger(config.type, state.simNs, config.preFrames, config.postFrames, config.label);
    if (index < 0) {
      setStatus(index === -2 ? "The evidence engine is busy sealing another event." : "The evidence engine rejected the trigger.", "alert");
      addLog("EVENT", `Trigger rejected with code ${index}`, "alert");
      return null;
    }
  } finally {
    state.triggerPending = false;
    refreshActionButtons();
  }

  const detail = state.engine.event(index);
  const record = {
    index,
    detail,
    config,
    active: detail.state === 0,
    createdAt: Date.now(),
    order: state.nextRecordOrder++,
    tamper: null,
  };
  state.events.set(index, record);
  state.activeEvent = record.active ? { index, config, record } : null;
  applyScene(config);

  if (kind === "impact") {
    ui.impactFlash.classList.remove("fire");
    void ui.impactFlash.offsetWidth;
    ui.impactFlash.classList.add("fire");
  }

  addLog(
    "EVENT",
    `${config.label} · ${fmtInt.format(detail.frameCount)} pre-roll frames locked${record.active ? " · post-roll capturing" : " · sealed immediately"}`,
    kind === "impact" ? "alert" : "warn",
  );
  setStatus(
    record.active
      ? `${config.label}: ${fmtDuration(detail.frameCount)} captured. Sealing ${fmtDuration(config.postFrames)} of post-roll.`
      : `${config.label}: bundle sealed.`,
    "warn",
  );
  refreshActionButtons();
  renderEvidenceVault();
  updateStats();
  if (!record.active) completeEvent(record, detail);
  return record;
}

function advanceActiveEvent() {
  if (!state.activeEvent) return;
  const record = state.activeEvent.record;
  const detail = state.engine.event(record.index);
  if (!detail) return;
  record.detail = detail;
  if (detail.state === 1) completeEvent(record, detail);
  else updateCardProgress(record, detail);
}

function completeEvent(record, detail) {
  if (!record || !record.active) return;
  record.active = false;
  record.detail = detail;
  state.activeEvent = null;
  state.lastSealedAt = Date.now();
  ui.cameraCard.classList.add("sealed-mode");
  ui.sceneTag.hidden = false;
  ui.sceneTagLabel.textContent = record.config.short;
  ui.sceneTagValue.textContent = "SEALED";
  ui.sceneTagNote.textContent = `ROOT ${shortHex(detail.root, 8, 6)}`;
  addLog(
    "SEAL",
    `${detail.label} sealed · ${fmtInt.format(detail.frameCount)} frames · ${detail.droppedFrames} dropped · ${shortHex(detail.root, 10, 6)}`,
    detail.verified ? "ok" : "alert",
  );
  setStatus(
    detail.verified
      ? `Evidence sealed and verified. ${fmtInt.format(detail.frameCount)} frames preserved with no gaps.`
      : "Evidence sealed, but chain verification failed. Treat this bundle as untrusted.",
    detail.verified ? "ok" : "alert",
  );
  renderEvidenceVault();
  updateStats();
  refreshActionButtons();
  clearSceneAfter(record);
}

function eventStatusText(record) {
  if (record.active) {
    const pct = Math.floor(progressPercent(record.detail, record.config));
    return `SEALING ${pct}%`;
  }
  if (record.tamper?.rejected) return "TAMPER REJECTED";
  if (record.detail.verified) return "SEALED · VERIFIED";
  return "VERIFY FAILED";
}

function progressPercent(detail, config) {
  if (!detail || !config.postFrames) return 100;
  const captured = Math.max(0, detail.frameCount - detail.preFrames);
  return clamp((captured / config.postFrames) * 100, 0, 100);
}

function updateCardProgress(record, detail) {
  const fill = $(`event-progress-${record.index}`);
  const stateLabel = $(`event-state-${record.index}`);
  if (!fill || !stateLabel) return;
  const pct = progressPercent(detail, record.config);
  fill.style.width = `${pct}%`;
  stateLabel.textContent = eventStatusText(record);
}

function eventCardMarkup(record) {
  const detail = record.detail;
  const config = record.config;
  const verified = !record.active && detail.verified;
  const stateText = eventStatusText(record);
  const classes = ["evidence-item"];
  if (record.active) classes.push("is-sealing");
  if (record.tamper) classes.push("is-tamper");
  const typeName = EVENT_NAMES[detail.type] || "manual";
  const typeClass = config.className === "impact" ? "impact" : config.className;
  const progress = record.active
    ? `<div class="evidence-progress"><i id="event-progress-${record.index}" style="width:${progressPercent(detail, config)}%"></i></div>`
    : "";
  const actionDisabled = record.active ? "disabled" : "";
  return `
    <article class="${classes.join(" ")}" data-index="${record.index}" data-event-id="${escapeHtml(detail.id)}">
      <div class="evidence-top">
        <span class="evidence-type ${typeClass}">${escapeHtml(typeName)}</span>
        <span class="evidence-state" id="event-state-${record.index}">${escapeHtml(stateText)}</span>
      </div>
      <div class="evidence-title">
        <h3>${escapeHtml(detail.label)}</h3>
        <time datetime="${new Date(record.createdAt).toISOString()}">${record.active ? "LIVE" : new Date(record.createdAt).toISOString().slice(11, 19)}</time>
      </div>
      <div class="evidence-metrics">
        <span><b>${fmtInt.format(detail.frameCount)}</b> frames</span>
        <span><b>${fmtDuration(detail.frameCount)}</b> window</span>
        <span><b>${fmtDuration(config.preFrames)}</b> pre-roll</span>
        <span><b>${fmtDuration(config.postFrames)}</b> post-roll</span>
        <span><b>${detail.droppedFrames}</b> dropped</span>
        <span><b>${(detail.bytes / 1024).toFixed(1)}</b> KiB</span>
      </div>
      ${progress}
      <div class="evidence-root"><span>ROOT</span><code title="${escapeHtml(detail.root)}">${escapeHtml(shortHex(detail.root, 18, 10))}</code></div>
      ${record.tamper ? `<div class="evidence-metrics"><span><b>Frame #${record.tamper.frameIndex + 1}</b> mutation ${record.tamper.rejected ? "rejected" : "NOT DETECTED"}</span></div>` : ""}
      <div class="evidence-actions">
        <button class="evidence-action" type="button" data-event-action="inspect" data-index="${record.index}">Inspect</button>
        <button class="evidence-action" type="button" data-event-action="verify" data-index="${record.index}" ${actionDisabled}>Verify</button>
        <button class="evidence-action" type="button" data-event-action="download" data-index="${record.index}" ${actionDisabled}>Bundle</button>
      </div>
    </article>`;
}

function renderEvidenceVault() {
  const records = [...state.events.values()].sort((a, b) => b.order - a.order).slice(0, MAX_EVENT_CARDS);
  ui.vaultCount.textContent = `${records.length} event${records.length === 1 ? "" : "s"}`;
  if (records.length === 0) {
    ui.eventList.innerHTML = `
      <div class="evidence-empty" id="evidenceEmpty">
        <span class="empty-glyph" aria-hidden="true">⌁</span>
        <div><strong>No incident sealed yet.</strong><p>Trigger an impact or traffic stop. The event keeps its pre-roll and exposes its chain root here.</p></div>
      </div>`;
    return;
  }
  ui.eventList.innerHTML = records.map(eventCardMarkup).join("");
}

function latestSealedRecord() {
  return [...state.events.values()]
    .filter((record) => !record.active && record.detail.verified)
    .sort((a, b) => b.order - a.order)[0] || null;
}

function runTamperTest(index) {
  const record = state.events.get(index);
  if (!record || record.active || !record.detail.verified) {
    setStatus("A sealed, verified event is required before testing a mutation.", "warn");
    addLog("SEAL", "Mutation test skipped: no sealed event available", "warn");
    return null;
  }

  const current = state.engine.event(index);
  if (!current || current.id !== record.detail.id) {
    setStatus("That evidence slot has already rotated out of the four-event window.", "alert");
    addLog("SEAL", "Mutation test target is no longer resident", "alert");
    return null;
  }

  const frames = state.engine.eventFrames(index, RING_CAPACITY);
  if (frames.length === 0) return null;
  const frameIndex = Math.min(41, frames.length - 1);
  const original = frames[frameIndex].digest;
  const mutated = state.engine.mutationDigest(original, 0x5a + state.tamperAttempts);
  const accepted = state.engine.verifyWithMutation(index, frameIndex, mutated);
  const originalStillValid = state.engine.verify(index);
  state.tamperAttempts += 1;
  record.tamper = {
    frameIndex,
    original,
    mutated,
    rejected: !accepted,
    originalStillValid,
    at: Date.now(),
  };

  addLog(
    "SEAL",
    !accepted
      ? `Frame #${frameIndex + 1} mutation rejected · original chain still verifies`
      : `Frame #${frameIndex + 1} mutation was NOT detected`,
    !accepted ? "ok" : "alert",
  );
  setStatus(
    !accepted
      ? `Tamper rejected at frame #${frameIndex + 1}. The original HMAC chain remains intact.`
      : "Critical: a mutated digest reproduced the stored event root.",
    !accepted ? "warn" : "alert",
  );
  renderEvidenceVault();
  openEvidenceDialog(index);
  return record;
}

function verifyEvent(index) {
  const record = state.events.get(index);
  if (!record || record.active) return;
  const verified = state.engine.verify(index);
  record.detail = state.engine.event(index) || record.detail;
  addLog(
    "VERIFY",
    `${record.detail.label}: ${verified ? "chain root + manifest MAC verified" : "verification failed"}`,
    verified ? "ok" : "alert",
  );
  setStatus(
    verified
      ? `${record.detail.label}: every frame MAC and the sealed manifest still match.`
      : `${record.detail.label}: verification failed. The bundle cannot be trusted.`,
    verified ? "ok" : "alert",
  );
  renderEvidenceVault();
}

function downloadEvent(index) {
  const record = state.events.get(index);
  if (!record || record.active) {
    setStatus("The event must finish sealing before it can be exported.", "warn");
    return;
  }
  const current = state.engine.event(index);
  if (!current || current.id !== record.detail.id) {
    setStatus("That evidence slot has rotated out of the four-event window.", "alert");
    return;
  }
  const bundle = createEvidenceBundle(state.engine, index);
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `blackbox-evidence-${current.id}.json`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  addLog("EXPORT", `Evidence bundle ${current.id} exported as JSON`, "info");
}

function killDashboardUi() {
  if (!state.ready || state.uiDown || state.resetting) return;
  const session = state.session;
  const before = state.engine.stats();
  const oldPid = state.uiPid;
  state.uiDown = true;
  ui.cameraCard.classList.add("ui-down");
  ui.procDashboard.classList.remove("is-restarting");
  ui.procDashboard.classList.add("is-dead");
  ui.procHam.classList.add("is-restarting");
  ui.uiNodeState.textContent = "SIGKILL · DEAD";
  ui.hamRestartText.textContent = `HAM conddeath detected PID ${oldPid}`;
  setCaptureState("Recording · UI isolated");
  setStatus(`Simulated kill of dashboard PID ${oldPid}. The C engine keeps recording while the HAM recovery replay runs.`, "alert");
  addLog("FAULT SIM", `SIGKILL scenario injected for dashboard PID ${oldPid}`, "alert");
  addLog("HAM SIM", "CONDDEATH recovery replay fired; restart action dispatched", "warn");
  refreshActionButtons();

  state.uiRestartTimer = setTimeout(() => {
    if (state.session !== session) return;
    ui.procDashboard.classList.remove("is-dead");
    ui.procDashboard.classList.add("is-restarting");
    ui.uiNodeState.textContent = "HAM respawning";
    ui.hamRestartText.textContent = "HAM restart action accepted · new process image loading";
      addLog("HAM SIM", "Restarting /proc/boot/bb_dashboard in the recovery replay", "warn");

    state.uiRespawnTimer = setTimeout(() => {
      if (state.session !== session) return;
      const after = state.engine.stats();
      const framesWritten = after.framesIngested - before.framesIngested;
      const dropped = after.framesDropped - before.framesDropped;
      state.uiDown = false;
      state.hamRestarts += 1;
      state.uiPid = 4400 + Math.floor(Math.random() * 5500);
      ui.cameraCard.classList.remove("ui-down");
      ui.procDashboard.classList.remove("is-dead", "is-restarting");
      ui.procHam.classList.remove("is-restarting");
      ui.uiNodeState.textContent = "alive · HAM supervised";
      ui.hamRestartCount.textContent = `${state.hamRestarts} restart${state.hamRestarts === 1 ? "" : "s"}`;
      ui.dashboardPid.textContent = `pid ${state.uiPid}`;
      ui.uiPidShort.textContent = String(state.uiPid);
      ui.hamRestartText.textContent = "HAM restart complete";
      setCaptureState("Recording");
      setStatus(`Recovery replay restored the UI as PID ${state.uiPid}. ${fmtInt.format(framesWritten)} frames advanced in the C engine; ${dropped} were dropped.`, dropped ? "alert" : "ok");
      addLog("HAM SIM", `Dashboard respawned as PID ${state.uiPid} · ${fmtInt.format(framesWritten)} frames advanced`, dropped ? "alert" : "ok");
      updateStats();
      refreshActionButtons();
    }, 560);
  }, 1200);
}

function floodCpu() {
  if (!state.ready || state.cpuFlood || state.uiDown || state.resetting) return;
  const session = state.session;
  const before = state.engine.stats();
  state.cpuFlood = true;
  state.cpuStartedAt = performance.now();
  state.cpuStartFrames = before.framesIngested;
  document.body.classList.add("app-cpu-flood");
  ui.cameraCard.classList.add("stress-mode");
  ui.schedulerLoad.textContent = "100%";
  ui.schedulerNote.textContent = "Emulated: target reserves recorder priority 45";
  const button = document.querySelector('[data-action="cpu-flood"]');
  button?.classList.add("is-active");
  const actionState = button?.querySelector(".sabotage-state");
  if (actionState) actionState.textContent = "RUNNING";
  setStatus("CPU-flood scenario started. The browser replays load against the C engine; the QNX target uses bb_stress.", "warn");
  addLog("FAULT SIM", "CPU-flood scenario started · no browser scheduler claim", "alert");
  refreshActionButtons();

  state.cpuTimer = setTimeout(() => {
    if (state.session !== session) return;
    const after = state.engine.stats();
    const framesWritten = after.framesIngested - state.cpuStartFrames;
    const dropped = after.framesDropped - before.framesDropped;
    state.cpuFlood = false;
    document.body.classList.remove("app-cpu-flood");
    ui.cameraCard.classList.remove("stress-mode");
    button?.classList.remove("is-active");
    if (actionState) actionState.textContent = "RUN";
    ui.schedulerLoad.textContent = "08%";
    ui.schedulerNote.textContent = "UI load cannot preempt the recorder";
    setStatus(`CPU-flood scenario complete. ${fmtInt.format(framesWritten)} more frames advanced with ${dropped} sequence gaps.`, dropped ? "alert" : "ok");
    addLog(
      "LOAD",
      `Flood complete · ${fmtInt.format(framesWritten)} frames · ${dropped} dropped · worst emulated latency ${(after.maxLatencyUs / 1000).toFixed(2)}ms`,
      dropped ? "alert" : "ok",
    );
    updateStats();
    refreshActionButtons();
  }, 6000);
}

function handleSabotage(action) {
  switch (action) {
    case "kill-ui":
      killDashboardUi();
      break;
    case "cpu-flood":
      floodCpu();
      break;
    case "impact":
      triggerEvent("impact");
      break;
    case "traffic-stop":
      triggerEvent("traffic");
      break;
    case "corrupt":
      corruptEvidence();
      break;
    default:
      break;
  }
}

class TourCancelled extends Error {
  constructor() {
    super("Guided proof cancelled");
    this.name = "TourCancelled";
  }
}

function tourDelay(milliseconds, token) {
  return new Promise((resolve, reject) => {
    setTimeout(() => {
      if (token !== state.tourToken) reject(new TourCancelled());
      else resolve();
    }, milliseconds);
  });
}

async function tourWait(predicate, timeoutMs, token, label) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (token !== state.tourToken) throw new TourCancelled();
    if (predicate()) return;
    await tourDelay(100, token);
  }
  throw new Error(`Guided proof timed out waiting for ${label}`);
}

function setTourStep(index, title, text) {
  const total = 7;
  ui.tourPanel.hidden = false;
  ui.tourPanel.classList.add("is-running");
  ui.tourPanel.classList.remove("is-complete");
  ui.tourStep.textContent = String(index + 1).padStart(2, "0");
  ui.tourCount.textContent = `${index + 1} / ${total}`;
  ui.tourProgress.style.width = `${((index + 1) / total) * 100}%`;
  ui.tourTitle.textContent = title;
  ui.tourText.textContent = text;
  ui.tourPanel.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function stopGuidedTour(message = "Guided proof stopped. Manual controls are unlocked.") {
  if (!state.tourRunning) return;
  state.tourToken += 1;
  state.tourRunning = false;
  state.tourComplete = false;
  ui.tourPanel.hidden = true;
  ui.tourPanel.classList.remove("is-running", "is-complete");
  setStatus(message, "warn");
  addLog("GUIDE", message, "warn");
  refreshActionButtons();
}

async function runGuidedTour() {
  if (!state.ready || state.resetting || state.tourRunning) return false;
  if (state.activeEvent || state.events.size > 0 || state.uiDown || state.cpuFlood) {
    await resetSimulation();
    if (!state.ready) return false;
  }

  const token = ++state.tourToken;
  state.tourRunning = true;
  state.tourComplete = false;
  refreshActionButtons();
  addLog("GUIDE", "Guided proof started · seven-step evidence run", "info");

  try {
    setTourStep(
      0,
      "The past is already evidence.",
      "The C ring is holding the last 60 seconds. This is not a post-impact save prompt: the pre-roll already exists before anyone presses a button.",
    );
    await tourDelay(1700, token);

    setTourStep(
      1,
      "Lock the traffic-stop witness.",
      "One trigger copies 1,800 pre-roll frames into an isolated event slot, then keeps recording a five-second post-roll.",
    );
    await tourDelay(450, token);
    const record = await triggerEvent("traffic");
    if (!record) throw new Error("The traffic-stop trigger was rejected");
    await tourDelay(650, token);

    setTourStep(
      2,
      "Kill the dashboard while the bundle is live.",
      "The UI is a separate scenario process. The evidence sequence must keep advancing while the HAM recovery replay restores the dashboard.",
    );
    killDashboardUi();
    await tourWait(() => !state.uiDown, 7000, token, "HAM recovery");
    await tourDelay(550, token);

    setTourStep(
      3,
      "Saturate the scheduler scenario.",
      "This is a browser load replay, not a QNX timing benchmark. The native target reserves priority 45 for the recorder and runs bb_stress outside the evidence path.",
    );
    floodCpu();
    await tourWait(() => !state.cpuFlood, 9000, token, "the CPU-load replay");

    setTourStep(
      4,
      "Seal the complete window.",
      "The bundle publishes only after post-roll. Its frame chain, manifest MAC, pre-roll boundary, and dropped-frame count are now fixed.",
    );
    await tourWait(
      () => record.detail.state === 1 && record.detail.verified,
      10000,
      token,
      "the witness bundle to seal",
    );
    await tourDelay(750, token);

    setTourStep(
      5,
      "Try to rewrite one frame.",
      "A replacement payload digest cannot reproduce the stored frame MAC or event root. The original chain must still verify after the probe.",
    );
    const tamperedRecord = runTamperTest(record.index);
    if (!tamperedRecord?.tamper?.rejected) throw new Error("The mutation probe was not rejected");
    await tourDelay(1900, token);

    state.tourComplete = true;
    setTourStep(
      6,
      "Proof complete: the timeline survived.",
      "The incident window below shows the 60-second pre-roll, the trigger, and the post-roll. The chain-walk shows exactly where the altered frame failed.",
    );
    ui.tourProgress.style.width = "100%";
    ui.tourCount.textContent = "COMPLETE";
    ui.tourPanel.classList.remove("is-running");
    ui.tourPanel.classList.add("is-complete");
    setStatus("Guided proof complete. The sealed timeline and rejected frame mutation are open for inspection.", "ok");
    addLog("GUIDE", "Guided proof complete · UI kill, load replay, seal, and mutation rejection exercised", "ok");
    openEvidenceDialog(record.index);
    return true;
  } catch (error) {
    if (!(error instanceof TourCancelled)) {
      console.error(error);
      setStatus(`Guided proof stopped: ${error.message}`, "alert");
      addLog("GUIDE", `Guided proof failed: ${error.message}`, "alert");
    }
    return false;
  } finally {
    if (token === state.tourToken) {
      state.tourRunning = false;
      ui.tourPanel.classList.remove("is-running");
      refreshActionButtons();
    }
  }
}

async function corruptEvidence() {
  if (!state.ready) return;
  if (state.activeEvent) {
    const sealed = latestSealedRecord();
    if (sealed) {
      runTamperTest(sealed.index);
    } else {
      setStatus("Wait for the active post-roll to seal before attempting a frame mutation.", "warn");
      addLog("SEAL", "Mutation test skipped while the event is still sealing", "warn");
    }
    return;
  }

  let record = latestSealedRecord();
  if (!record) {
    record = await triggerEvent("tamper");
    if (!record) return;
  }
  runTamperTest(record.index);
}

function framePreviewMarkup(frames, targetIndex = -1) {
  if (!frames.length) return "";
  const indexes = new Set([0, 1, 2, 3, frames.length - 2, frames.length - 1]);
  if (targetIndex >= 0) indexes.add(targetIndex);
  return [...indexes]
    .filter((index) => index >= 0 && index < frames.length)
    .sort((a, b) => a - b)
    .map((index) => {
      const frame = frames[index];
      return `<div class="frame-row"><span>#${index + 1}</span><span>seq ${frame.seq}</span><code>${frame.digest}</code></div>`;
    })
    .join("");
}

function chainBreakMarkup(frames, tamper) {
  if (!tamper || frames.length === 0) return "";
  const start = Math.max(0, tamper.frameIndex - 2);
  const end = Math.min(frames.length - 1, tamper.frameIndex + 3);
  const nodes = [];
  for (let index = start; index <= end; index += 1) {
    const frame = frames[index];
    const broken = index === tamper.frameIndex;
    nodes.push(`
      <div class="chain-node ${broken ? "is-broken" : ""}">
        <span>FRAME #${index + 1}</span>
        <strong>${broken ? "DIGEST SWAP" : "HMAC OK"}</strong>
        <code>${broken ? shortHex(tamper.mutated, 10, 6) : shortHex(frame.mac, 10, 6)}</code>
      </div>`);
    if (index < end) nodes.push(`<span class="chain-connector ${index >= tamper.frameIndex && index < tamper.frameIndex + 1 ? "is-broken" : ""}">${index === tamper.frameIndex ? "×" : "→"}</span>`);
  }
  return `<div class="chain-window"><div class="chain-window-head"><span>CHAIN WALK</span><b>${tamper.rejected ? "BROKEN AT FRAME #" + (tamper.frameIndex + 1) : "MUTATION ACCEPTED"}</b></div><div class="chain-window-track">${nodes.join("")}</div></div>`;
}

function incidentTimelineMarkup(frames, detail, config) {
  if (frames.length < 3 || !config) return "";
  const sampleTarget = 140;
  const sampleStep = Math.max(1, Math.ceil(frames.length / sampleTarget));
  const points = [];

  for (let index = 0; index < frames.length; index += sampleStep) {
    const payloadText = state.engine.payloadFor(frames[index].seq);
    if (!payloadText) continue;
    try {
      const payload = JSON.parse(payloadText);
      points.push({
        index,
        speed: Number(payload.speed_kph) || 0,
        g: Math.hypot(Number(payload.gx) || 0, Number(payload.gy) || 0, Number(payload.gz) || 0),
      });
    } catch {
      // A malformed payload is already an export failure; the chain verifier will reject it there.
    }
  }
  if (points.length < 3) return "";

  const width = 960;
  const height = 118;
  const verticalPadding = 9;
  const plotHeight = height - verticalPadding * 2;
  const peakG = Math.max(1.1, ...points.map((point) => point.g));
  const peakSpeed = Math.max(10, ...points.map((point) => point.speed));
  const triggerFrame = clamp(config.preFrames, 0, frames.length);
  const dividerX = (triggerFrame / Math.max(1, frames.length - 1)) * width;
  const pointX = (index) => (index / Math.max(1, frames.length - 1)) * width;
  const plotY = (value, peak) => verticalPadding + plotHeight - clamp(value / peak, 0, 1) * plotHeight;
  const gLine = points
    .map((point) => `${pointX(point.index).toFixed(1)},${plotY(point.g, peakG).toFixed(1)}`)
    .join(" ");
  const speedLine = points
    .map((point) => `${pointX(point.index).toFixed(1)},${plotY(point.speed, peakSpeed).toFixed(1)}`)
    .join(" ");
  const preDuration = fmtDuration(triggerFrame);
  const postDuration = fmtDuration(Math.max(0, frames.length - triggerFrame));

  return `
    <figure class="incident-timeline">
      <figcaption><span>INCIDENT WINDOW</span><b>${fmtInt.format(triggerFrame)} frames held before ${escapeHtml(config.short)}</b></figcaption>
      <div class="incident-plot">
        <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" role="img" aria-label="Incident pre-roll and post-roll telemetry: ${detail.frameCount} bound frames">
          <defs>
            <linearGradient id="incidentGradient" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stop-color="rgba(102,246,191,0.03)"/>
              <stop offset="1" stop-color="rgba(102,246,191,0.14)"/>
            </linearGradient>
          </defs>
          <rect class="incident-pre" x="0" y="0" width="${dividerX.toFixed(1)}" height="${height}"/>
          <rect class="incident-post" x="${dividerX.toFixed(1)}" y="0" width="${Math.max(0, width - dividerX).toFixed(1)}" height="${height}"/>
          <line class="incident-trigger-line" x1="${dividerX.toFixed(1)}" y1="0" x2="${dividerX.toFixed(1)}" y2="${height}"/>
          <polyline class="incident-speed-line" points="${speedLine}"/>
          <polyline class="incident-g-line" points="${gLine}"/>
        </svg>
      </div>
      <div class="incident-axis"><span>PRE-ROLL · ${preDuration}</span><b>${escapeHtml(config.short)}</b><span>POST-ROLL · ${postDuration}</span></div>
      <div class="incident-legend"><span class="is-g">G MAGNITUDE · PEAK ${peakG.toFixed(2)} g</span><span class="is-speed">SPEED · PEAK ${Math.round(peakSpeed)} KM/H</span><span>${fmtInt.format(detail.frameCount)} FRAMES BOUND</span></div>
    </figure>`;
}

function visualEvidenceMarkup(frames) {
  for (const frame of frames) {
    const payloadText = state.engine.payloadFor(frame.seq);
    if (!payloadText) continue;
    let payload;
    try {
      payload = JSON.parse(payloadText);
    } catch {
      continue;
    }
    if (typeof payload.visual_sha256 !== "string") continue;
    const visual = state.engine.visualFor(frame.seq);
    if (!visual || visual.sha256 !== payload.visual_sha256) continue;
    return `
      <figure class="event-visual">
        <div class="event-visual-frame">
          <img src="data:${escapeHtml(visual.mime)};base64,${visual.data}" width="${visual.width}" height="${visual.height}" alt="Synthetic trigger frame bound to signed evidence sequence ${frame.seq}">
          <span class="event-visual-tag">TRIGGER FRAME · SYNTHETIC TWIN</span>
        </div>
        <figcaption><span>VISUAL EVIDENCE · ${(visual.bytes / 1024).toFixed(1)} KiB JPEG</span><b>bound at seq ${frame.seq}</b><code>SHA-256 ${shortHex(visual.sha256, 14, 8)}</code><small>The image bytes are re-hashed by both verifiers and bound into this frame's signed payload.</small></figcaption>
      </figure>`;
  }
  return "";
}

function openEvidenceDialog(index) {
  const record = state.events.get(index);
  if (!record) return;
  const detail = state.engine.event(index);
  if (!detail) {
    setStatus("That evidence slot has rotated out of the resident window.", "alert");
    return;
  }
  record.detail = detail;
  state.dialogIndex = index;
  const frames = state.engine.eventFrames(index, RING_CAPACITY);
  const statusTone = record.active ? "CAPTURE IN PROGRESS" : detail.verified ? "CHAIN VERIFIED" : "VERIFICATION FAILED";
  const bannerClass = record.active || detail.verified ? "detail-banner" : "detail-banner alert";
  const tamper = record.tamper;
  const tamperMarkup = tamper ? `
    <div class="tamper-result ${tamper.rejected ? "" : "ok"}">
      <strong>${tamper.rejected ? "MUTATION REJECTED" : "MUTATION NOT DETECTED"}</strong><br>
      Frame #${tamper.frameIndex + 1} replacement digest: ${tamper.mutated}<br>
      ${tamper.rejected ? "The replacement cannot reproduce the stored frame MAC or event root." : "The evidence engine accepted the replacement. Investigate immediately."}<br>
      Original chain: ${tamper.originalStillValid ? "still verifies" : "failed verification"}
    </div>
    ${chainBreakMarkup(frames, tamper)}` : "";
  const actionDisabled = record.active ? "disabled" : "";
  const macText = detail.state === 1 ? detail.manifestMac : "pending until the post-roll seals";
  const visualMarkup = visualEvidenceMarkup(frames);

  ui.dialogKicker.textContent = record.active ? "LIVE EVIDENCE EVENT" : "SEALED EVIDENCE BUNDLE";
  ui.dialogTitle.textContent = detail.label;
  const timelineMarkup = incidentTimelineMarkup(frames, detail, record.config);
  ui.dialogBody.innerHTML = `
    <div class="${bannerClass}"><i></i>${escapeHtml(statusTone)} · ${detail.verified ? "all per-frame MACs and the manifest match" : record.active ? `${fmtDuration(detail.frameCount)} captured so far` : "do not rely on this bundle"}</div>
    <div class="detail-grid">
      <div class="detail-stat"><span>Event ID</span><strong>${escapeHtml(detail.id)}</strong></div>
      <div class="detail-stat"><span>State</span><strong>${detail.state === 1 ? "sealed" : "sealing"}</strong></div>
      <div class="detail-stat"><span>Frames</span><strong>${fmtInt.format(detail.frameCount)}</strong></div>
      <div class="detail-stat"><span>Dropped</span><strong>${detail.droppedFrames}</strong></div>
      <div class="detail-stat"><span>Sequence</span><strong>${detail.firstSeq} → ${detail.lastSeq}</strong></div>
      <div class="detail-stat"><span>Window</span><strong>${fmtDuration(detail.frameCount)} · ${(detail.bytes / 1024).toFixed(1)} KiB</strong></div>
      <div class="detail-stat"><span>Trigger source</span><strong>${EVENT_NAMES[detail.type] || "manual"}</strong></div>
      <div class="detail-stat"><span>Recorded at</span><strong>${new Date(record.createdAt).toISOString().slice(11, 19)} UTC</strong></div>
    </div>
    ${visualMarkup}
    ${timelineMarkup}
    <div class="hash-block"><span>Rolling chain root</span><code>${detail.root}</code></div>
    <div class="hash-block"><span>HMAC-SHA256 manifest MAC</span><code>${macText}</code></div>
    ${tamperMarkup}
    <div class="frame-table">
      <div class="frame-table-head"><span>Frame</span><span>Sequence</span><span>SHA-256 payload digest</span></div>
      ${framePreviewMarkup(frames, tamper?.frameIndex ?? -1)}
    </div>
    <div class="dialog-actions">
      <button class="dialog-action primary" type="button" data-dialog-action="download" ${actionDisabled}>Download JSON bundle</button>
      <button class="dialog-action" type="button" data-dialog-action="verify" ${actionDisabled}>Verify chain</button>
      <button class="dialog-action danger" type="button" data-dialog-action="tamper" ${actionDisabled}>Alter frame #42</button>
      <button class="dialog-action" type="button" data-dialog-action="close">Close</button>
    </div>
    <p class="dialog-note"><strong>Demo signing key.</strong> The browser uses a published key so the verification flow is inspectable. The QNX signer loads or creates a device key on disk; neither replaces a production secure element or legal chain-of-custody process.</p>`;

  if (!ui.evidenceDialog.open) ui.evidenceDialog.showModal();
  ui.dialogBody.scrollTop = 0;
}

function openAboutDialog() {
  state.dialogIndex = null;
  ui.dialogKicker.textContent = "PROOF MODE";
  ui.dialogTitle.textContent = "About this digital twin";
  ui.dialogBody.innerHTML = `
    <div class="detail-banner"><i></i>THE CORE IS REAL · THE HOSTED QNX CLAIM IS LIMITED</div>
    <div class="about-copy">
      <div><span class="panel-kicker">RUNNING IN THIS TAB</span><p>The dashcam scene is synthetic. The ring buffer, SHA-256 frame chain, HMAC manifest, pre-roll copy, post-roll sealing, sequence-gap accounting, and mutation rejection are the C implementation from <code>core/</code>, compiled to WebAssembly. Failure controls are scenario injections, not a benchmark of your browser's scheduler.</p></div>
      <div><span class="panel-kicker">IN THE QNX TARGET</span><p>QNX SDP 8.0 <code>qcc</code> 12.2.0 built all seven native processes. A self-built QNX 8.0.0 image boots in QEMU and runs the capture, recorder, sealer, dashboard, HAM, and stress binaries. HAM restarted a killed dashboard and recorder; native impact and traffic-stop bundles sealed with zero reported sequence gaps and pass the media-binding verifier.</p></div>
      <div><span class="panel-kicker">WHAT IS STILL OUT OF SCOPE</span><p>The native source uses eight bundled synthetic JPEG test frames, not a camera. Power-loss durability, hardware worst-case microsecond latency, and legal admissibility are not claimed. The browser fault controls remain scenario injections, not a scheduler benchmark.</p></div>
    </div>
    <div class="dialog-actions">
      <button class="dialog-action primary" type="button" data-dialog-action="architecture">See the architecture</button>
      <button class="dialog-action" type="button" data-dialog-action="close">Close</button>
    </div>`;
  if (!ui.evidenceDialog.open) ui.evidenceDialog.showModal();
  ui.dialogBody.scrollTop = 0;
}

function closeEvidenceDialog() {
  if (ui.evidenceDialog.open) ui.evidenceDialog.close();
  state.dialogIndex = null;
}

function handleDialogAction(action) {
  if (action === "close") {
    closeEvidenceDialog();
    return;
  }
  if (action === "architecture") {
    closeEvidenceDialog();
    document.getElementById("architecture")?.scrollIntoView({ behavior: "smooth" });
    return;
  }
  const index = state.dialogIndex;
  if (index === null) return;
  if (action === "download") downloadEvent(index);
  if (action === "tamper") runTamperTest(index);
  if (action === "verify") {
    verifyEvent(index);
    openEvidenceDialog(index);
  }
}

const renderer = {
  ctx: null,
  width: 0,
  height: 0,
  dpr: 1,
  rain: Array.from({ length: 72 }, (_, index) => ({
    x: (index * 0.61803398875) % 1,
    y: (index * 0.41421356237) % 1,
    speed: 0.45 + ((index * 17) % 31) / 40,
    length: 5 + ((index * 13) % 14),
  })),
};

function resizeCanvas() {
  if (!renderer.ctx) return;
  const rect = ui.canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const pixelWidth = Math.round(rect.width * dpr);
  const pixelHeight = Math.round(rect.height * dpr);
  if (ui.canvas.width !== pixelWidth || ui.canvas.height !== pixelHeight) {
    ui.canvas.width = pixelWidth;
    ui.canvas.height = pixelHeight;
    renderer.width = rect.width;
    renderer.height = rect.height;
    renderer.dpr = dpr;
    renderer.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
}

function drawSky(ctx, width, height, horizon, t) {
  const sky = ctx.createLinearGradient(0, 0, 0, horizon);
  sky.addColorStop(0, state.sceneMode === "traffic" ? "#07131e" : "#07111b");
  sky.addColorStop(0.55, state.sceneMode === "traffic" ? "#122534" : "#182b38");
  sky.addColorStop(0.84, "#39434a");
  sky.addColorStop(1, state.sceneMode === "impact" ? "#5d4034" : "#6b5c49");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, horizon + 4);

  const glow = ctx.createRadialGradient(width * 0.54, horizon * 0.93, 0, width * 0.54, horizon * 0.93, width * 0.42);
  glow.addColorStop(0, "rgba(225, 171, 107, 0.18)");
  glow.addColorStop(0.45, "rgba(141, 107, 80, 0.07)");
  glow.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, horizon + 10);

  ctx.fillStyle = "rgba(222, 233, 229, 0.35)";
  for (let i = 0; i < 34; i += 1) {
    const x = ((i * 173.31 + 41) % width);
    const y = ((i * 71.77 + 19) % Math.max(1, horizon * 0.63));
    const radius = i % 7 === 0 ? 1.1 : 0.65;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  const parallax = (t * currentSpeed() * 1.1) % (width + 180);
  ctx.fillStyle = "rgba(8, 16, 22, 0.86)";
  for (let i = 0; i < 22; i += 1) {
    const buildingWidth = 18 + ((i * 29) % 48);
    const buildingHeight = 7 + ((i * 37) % 38);
    const x = ((i * 83 - parallax + width + 180) % (width + 180)) - 90;
    ctx.fillRect(x, horizon - buildingHeight, buildingWidth, buildingHeight + 3);
  }

  ctx.fillStyle = "rgba(15, 27, 33, 0.95)";
  ctx.beginPath();
  ctx.moveTo(0, horizon);
  for (let x = 0; x <= width + 20; x += 20) {
    const y = horizon - 4 - Math.sin(x * 0.017 + 1.2) * 7 - Math.sin(x * 0.009) * 10;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(width, horizon + 3);
  ctx.lineTo(0, horizon + 3);
  ctx.closePath();
  ctx.fill();
}

function roadHalfWidth(y, width, height, horizon) {
  const p = clamp((y - horizon) / Math.max(1, height - horizon), 0, 1);
  return width * 0.025 + width * 0.79 * Math.pow(p, 1.52);
}

function drawRoad(ctx, width, height, horizon, t) {
  const center = width * 0.5 + Math.sin(t * 0.16) * width * 0.018;
  const topHalf = roadHalfWidth(horizon + 2, width, height, horizon);
  const bottomHalf = roadHalfWidth(height, width, height, horizon);

  ctx.beginPath();
  ctx.moveTo(center - bottomHalf * 1.23, height);
  ctx.lineTo(center - topHalf * 1.4, horizon);
  ctx.lineTo(center + topHalf * 1.4, horizon);
  ctx.lineTo(center + bottomHalf * 1.23, height);
  ctx.closePath();
  const shoulder = ctx.createLinearGradient(0, horizon, 0, height);
  shoulder.addColorStop(0, "#1a2226");
  shoulder.addColorStop(1, "#080c10");
  ctx.fillStyle = shoulder;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(center - bottomHalf, height);
  ctx.lineTo(center - topHalf, horizon);
  ctx.lineTo(center + topHalf, horizon);
  ctx.lineTo(center + bottomHalf, height);
  ctx.closePath();
  const asphalt = ctx.createLinearGradient(0, horizon, 0, height);
  asphalt.addColorStop(0, "#273037");
  asphalt.addColorStop(0.42, "#20272d");
  asphalt.addColorStop(1, "#171d22");
  ctx.fillStyle = asphalt;
  ctx.fill();

  ctx.strokeStyle = "rgba(197, 211, 205, 0.3)";
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(center - topHalf, horizon);
  ctx.lineTo(center - bottomHalf * 0.94, height);
  ctx.moveTo(center + topHalf, horizon);
  ctx.lineTo(center + bottomHalf * 0.94, height);
  ctx.stroke();

  const phase = (t * currentSpeed() / 67) % 1;
  for (const lane of [-1 / 3, 1 / 3]) {
    for (let index = 0; index < 13; index += 1) {
      let z = index / 13 + phase;
      z -= Math.floor(z);
      if (z < 0.02) continue;
      const z2 = Math.min(1, z + 0.032 + z * 0.018);
      const y1 = horizon + (height - horizon) * Math.pow(z, 1.78);
      const y2 = horizon + (height - horizon) * Math.pow(z2, 1.78);
      const half1 = roadHalfWidth(y1, width, height, horizon);
      const half2 = roadHalfWidth(y2, width, height, horizon);
      const x1 = center + half1 * lane * 0.9;
      const x2 = center + half2 * lane * 0.9;
      ctx.strokeStyle = `rgba(226, 224, 202, ${0.18 + z * 0.6})`;
      ctx.lineWidth = Math.max(1, z * 3.8);
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    }
  }

  for (let index = 0; index < 12; index += 1) {
    let z = index / 12 + (t * currentSpeed() / 54) % (1 / 12);
    z %= 1;
    const y = horizon + (height - horizon) * Math.pow(z, 1.72);
    const half = roadHalfWidth(y, width, height, horizon);
    const alpha = 0.18 + z * 0.62;
    ctx.fillStyle = `rgba(245, 176, 91, ${alpha})`;
    ctx.beginPath();
    ctx.arc(center - half * 1.06, y, Math.max(0.7, z * 2.1), 0, Math.PI * 2);
    ctx.arc(center + half * 1.06, y, Math.max(0.7, z * 2.1), 0, Math.PI * 2);
    ctx.fill();
  }

  return { center, topHalf, bottomHalf };
}

function drawLeadingVehicle(ctx, width, height, horizon, road, t) {
  const elapsed = state.sceneMode === "impact" && state.impactStartedAt ? (performance.now() - state.impactStartedAt) / 1000 : 99;
  const laneShift = state.sceneMode === "traffic" ? width * 0.24 : 0;
  const x = road.center + Math.sin(t * 0.27) * width * 0.018 + laneShift;
  const y = horizon + height * (elapsed < 2.4 ? 0.165 + Math.min(0.06, elapsed * 0.025) : 0.16);
  const carWidth = width * (elapsed < 2.4 ? 0.152 + Math.min(0.026, elapsed * 0.012) : 0.145);
  const carHeight = carWidth * 0.38;
  const left = x - carWidth / 2;
  const top = y - carHeight * 0.62;

  ctx.fillStyle = "rgba(4, 7, 9, 0.32)";
  ctx.beginPath();
  ctx.ellipse(x, y + carHeight * 0.5, carWidth * 0.62, carHeight * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();

  const body = ctx.createLinearGradient(left, top, left, top + carHeight);
  body.addColorStop(0, "#202a30");
  body.addColorStop(0.55, "#10171c");
  body.addColorStop(1, "#070b0e");
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.roundRect(left, top, carWidth, carHeight, Math.max(3, carWidth * 0.06));
  ctx.fill();

  ctx.fillStyle = "rgba(57, 74, 81, 0.8)";
  ctx.beginPath();
  ctx.roundRect(left + carWidth * 0.13, top - carHeight * 0.22, carWidth * 0.74, carHeight * 0.38, carWidth * 0.07);
  ctx.fill();
  ctx.fillStyle = "rgba(7, 14, 18, 0.74)";
  ctx.beginPath();
  ctx.roundRect(left + carWidth * 0.18, top - carHeight * 0.15, carWidth * 0.64, carHeight * 0.25, carWidth * 0.04);
  ctx.fill();

  for (const side of [0, 1]) {
    const lx = left + carWidth * (side ? 0.79 : 0.21);
    const glow = ctx.createRadialGradient(lx, top + carHeight * 0.45, 0, lx, top + carHeight * 0.45, carWidth * 0.13);
    glow.addColorStop(0, "rgba(255, 70, 72, 0.95)");
    glow.addColorStop(0.28, "rgba(255, 43, 47, 0.32)");
    glow.addColorStop(1, "rgba(255, 43, 47, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(lx - carWidth * 0.14, top + carHeight * 0.25, carWidth * 0.28, carHeight * 0.42);
    ctx.fillStyle = "#ff6461";
    ctx.beginPath();
    ctx.roundRect(lx - carWidth * 0.065, top + carHeight * 0.39, carWidth * 0.13, carHeight * 0.13, 2);
    ctx.fill();
  }

  ctx.fillStyle = "#172127";
  ctx.fillRect(left + carWidth * 0.36, y + carHeight * 0.04, carWidth * 0.28, carHeight * 0.26);
  ctx.fillStyle = "rgba(205, 218, 211, 0.42)";
  ctx.font = `${Math.max(4, carWidth * 0.038)}px monospace`;
  ctx.textAlign = "center";
  ctx.fillText("BBX-0926", x, y + carHeight * 0.22);
}

function drawPoliceLights(ctx, width, height, horizon, t) {
  if (state.sceneMode !== "traffic") return;
  const a = (Math.sin(t * 9.5) + 1) / 2;
  const b = 1 - a;
  const drawGlow = (x, color, opacity) => {
    const gradient = ctx.createRadialGradient(x, horizon * 0.82, 0, x, horizon * 0.82, width * 0.32);
    gradient.addColorStop(0, color.replace("ALPHA", (0.34 * opacity).toFixed(3)));
    gradient.addColorStop(0.47, color.replace("ALPHA", (0.1 * opacity).toFixed(3)));
    gradient.addColorStop(1, color.replace("ALPHA", "0"));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
  };
  drawGlow(width * 0.17, "rgba(255, 41, 58, ALPHA)", a);
  drawGlow(width * 0.83, "rgba(41, 119, 255, ALPHA)", b);
}

function drawRain(ctx, width, height, t) {
  ctx.strokeStyle = "rgba(174, 210, 218, 0.18)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const drop of renderer.rain) {
    const x = ((drop.x + t * 0.012) % 1) * width;
    const y = ((drop.y + t * drop.speed * 0.29) % 1) * height;
    ctx.moveTo(x, y);
    ctx.lineTo(x - 2.3, y + drop.length);
  }
  ctx.stroke();
}

function drawImpactCracks(ctx, width, height, now) {
  if (state.sceneMode !== "impact" || !state.impactStartedAt) return;
  const elapsed = (now - state.impactStartedAt) / 1000;
  if (elapsed > 3.8) return;
  const alpha = clamp(1 - elapsed / 3.8, 0, 1) * 0.58;
  const originX = width * 0.31;
  const originY = height * 0.27;
  ctx.strokeStyle = `rgba(235, 244, 240, ${alpha})`;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  for (let i = 0; i < 13; i += 1) {
    const angle = (i / 13) * Math.PI * 2 + 0.22;
    const length = (0.1 + ((i * 17) % 9) / 40) * width;
    const midX = originX + Math.cos(angle) * length * 0.48 + Math.sin(i * 3) * 9;
    const midY = originY + Math.sin(angle) * length * 0.48 + Math.cos(i * 5) * 6;
    ctx.moveTo(originX, originY);
    ctx.lineTo(midX, midY);
    ctx.lineTo(originX + Math.cos(angle + 0.04) * length, originY + Math.sin(angle + 0.04) * length);
  }
  ctx.stroke();
}

function drawCabin(ctx, width, height) {
  ctx.fillStyle = "rgba(2, 4, 5, 0.84)";
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(width * 0.075, 0);
  ctx.bezierCurveTo(width * 0.04, height * 0.25, width * 0.03, height * 0.58, 0, height * 0.82);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(width, 0);
  ctx.lineTo(width * 0.925, 0);
  ctx.bezierCurveTo(width * 0.96, height * 0.25, width * 0.97, height * 0.58, width, height * 0.82);
  ctx.closePath();
  ctx.fill();

  const hood = ctx.createLinearGradient(0, height * 0.78, 0, height);
  hood.addColorStop(0, "#11181b");
  hood.addColorStop(0.18, "#1e2527");
  hood.addColorStop(0.2, "#0b0f11");
  hood.addColorStop(1, "#040607");
  ctx.fillStyle = hood;
  ctx.beginPath();
  ctx.moveTo(0, height * 0.85);
  ctx.bezierCurveTo(width * 0.2, height * 0.77, width * 0.8, height * 0.77, width, height * 0.84);
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = "rgba(129, 165, 159, 0.12)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(width * 0.1, height * 0.83);
  ctx.bezierCurveTo(width * 0.3, height * 0.78, width * 0.7, height * 0.78, width * 0.9, height * 0.83);
  ctx.stroke();
}

function drawFrame(now) {
  const ctx = renderer.ctx;
  if (!ctx) return;
  resizeCanvas();
  if (renderer.width <= 0 || renderer.height <= 0) {
    requestAnimationFrame(drawFrame);
    return;
  }
  if (state.uiDown) {
    requestAnimationFrame(drawFrame);
    return;
  }

  const width = renderer.width;
  const height = renderer.height;
  const t = now / 1000;
  const horizon = height * 0.415 + Math.sin(t * 0.11) * 2.5;
  const impactElapsed = state.impactStartedAt ? (now - state.impactStartedAt) / 1000 : 99;
  const shake = state.sceneMode === "impact" && impactElapsed < 1.1 ? (1 - impactElapsed / 1.1) * 5 : 0;

  ctx.clearRect(0, 0, width, height);
  ctx.save();
  if (shake > 0) ctx.translate(Math.sin(now * 0.09) * shake, Math.cos(now * 0.14) * shake * 0.5);
  const webcamLive = state.webcam && state.webcam.readyState >= 2;
  if (webcamLive) {
    try {
      ctx.drawImage(state.webcam, 0, 0, width, height);
    } catch {
      webcamLive = false;
    }
  }
  if (!webcamLive) {
    drawSky(ctx, width, height, horizon, t);
    const road = drawRoad(ctx, width, height, horizon, t);
    drawLeadingVehicle(ctx, width, height, horizon, road, t);
  }
  drawPoliceLights(ctx, width, height, horizon, t);
  drawRain(ctx, width, height, t);
  drawCabin(ctx, width, height);
  drawImpactCracks(ctx, width, height, now);
  ctx.restore();

  const haze = ctx.createLinearGradient(0, horizon - 10, 0, height);
  haze.addColorStop(0, "rgba(96, 123, 127, 0.07)");
  haze.addColorStop(0.35, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = haze;
  ctx.fillRect(0, horizon - 10, width, height - horizon + 10);

  requestAnimationFrame(drawFrame);
}

function initRenderer() {
  renderer.ctx = ui.canvas.getContext("2d", { alpha: false });
  if (!renderer.ctx) return;
  resizeCanvas();
  if ("ResizeObserver" in window) new ResizeObserver(resizeCanvas).observe(ui.cameraStage);
  else window.addEventListener("resize", resizeCanvas);
  requestAnimationFrame(drawFrame);
}

function initWebcam() {
  if (!navigator.mediaDevices?.getUserMedia) {
    state.webcamError = "getUserMedia unavailable";
    return;
  }
  navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } })
    .then((stream) => {
      const video = document.createElement("video");
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;
      video.setAttribute("playsinline", "");
      video.style.display = "none";
      document.body.appendChild(video);
      video.play().catch(() => {});
      state.webcam = video;
    })
    .catch((err) => {
      state.webcamError = String(err?.name || err);
    });
}

function wireInteractions() {
  document.querySelectorAll("[data-action]").forEach((button) => {
    button.addEventListener("click", () => handleSabotage(button.dataset.action));
  });
  ui.panicButton.addEventListener("click", () => triggerEvent("panic"));
  ui.tourButton.addEventListener("click", runGuidedTour);
  ui.tourStopButton.addEventListener("click", () => stopGuidedTour());
  ui.aboutButton.addEventListener("click", openAboutDialog);
  ui.resetButton.addEventListener("click", () => {
    if (state.resetting) return;
    resetSimulation();
    setStatus("Simulation reset. A new 60-second evidence ring is being primed.");
  });

  ui.eventList.addEventListener("click", (event) => {
    const action = event.target.closest("[data-event-action]");
    if (!action) return;
    const index = Number(action.dataset.index);
    if (!Number.isInteger(index)) return;
    if (action.dataset.eventAction === "inspect") openEvidenceDialog(index);
    if (action.dataset.eventAction === "verify") verifyEvent(index);
    if (action.dataset.eventAction === "download") downloadEvent(index);
  });

  ui.dialogBody.addEventListener("click", (event) => {
    const action = event.target.closest("[data-dialog-action]");
    if (!action) return;
    handleDialogAction(action.dataset.dialogAction);
  });
  ui.dialogClose.addEventListener("click", closeEvidenceDialog);
  ui.evidenceDialog.addEventListener("click", (event) => {
    if (event.target === ui.evidenceDialog) closeEvidenceDialog();
  });
  ui.evidenceDialog.addEventListener("close", () => {
    state.dialogIndex = null;
  });
}

function debugSnapshot() {
  const stats = state.engine?.stats() || null;
  return {
    ready: state.ready,
    frames: stats?.framesIngested || 0,
    drops: stats?.framesDropped || 0,
    ringCount: stats?.ringCount || 0,
    sealed: stats?.eventsSealed || 0,
    activeEvent: Boolean(state.activeEvent),
    events: [...state.events.values()].map((record) => ({
      index: record.index,
      id: record.detail.id,
      label: record.detail.label,
      active: record.active,
      verified: record.detail.verified,
      frames: record.detail.frameCount,
      dropped: record.detail.droppedFrames,
      tamperRejected: record.tamper?.rejected ?? null,
    })),
    uiDown: state.uiDown,
    hamRestarts: state.hamRestarts,
    cpuFlood: state.cpuFlood,
    tourRunning: state.tourRunning,
    tourComplete: state.tourComplete,
    chain: stats?.chain || null,
  };
}

wireInteractions();
window.blackboxDash = {
  ready: boot(),
  trigger: triggerEvent,
  tour: runGuidedTour,
  stopTour: stopGuidedTour,
  killUi: killDashboardUi,
  floodCpu,
  tamper: corruptEvidence,
  reset: resetSimulation,
  snapshot: debugSnapshot,
  verify: verifyEvent,
  openEvidence: openEvidenceDialog,
  bundle: (index) => createEvidenceBundle(state.engine, index),
};
