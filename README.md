# BlackBox Dash

**A tamper-evident crash and traffic-stop recorder for QNX 8.0 — with a live browser digital twin, a bound trigger-frame visual, an inspectable incident timeline, and an independent verifier.**

**[Watch the clean 1:24 demo film](https://shotstack-studio.vercel.app/final/BlackBox-Demo-YouTube.mp4)**

[![portable-ci](https://github.com/NSEVEjk0/blackbox-dash/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/NSEVEjk0/blackbox-dash/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-66f6bf.svg)](LICENSE)

[Run the chaos lab](https://blackbox-dash.vercel.app) · [Verify a bundle](https://blackbox-dash.vercel.app/verifier.html) · [Download a release](https://github.com/NSEVEjk0/blackbox-dash/releases/latest) · [Source](https://github.com/NSEVEjk0/blackbox-dash) · [Why QNX, measured](docs/WHY-QNX.md) · [Proof and limitations](docs/PROOF.md) · [Codelab](docs/CODELAB.md)

BlackBox Dash is built around one rule: **the evidence path must not depend on the dashboard staying alive.** A UI crash, a saturated CPU, or a user trying to alter a saved frame should not be able to stop the recording or quietly change its meaning.

The repository contains:

- a portable C evidence core with a 3,000-frame pre-roll ring, per-frame HMACs, a rolling SHA-256 chain, and four sealed event slots;
- a QNX 8.0 target split across capture, recorder, sealer, dashboard, HAM registrar, and CPU-stress processes using `MsgSend` / `MsgReceive`, `SCHED_FIFO`, and HAM `CONDDEATH` recovery;
- a browser digital twin that compiles the same C core to WebAssembly, so anyone can operate the failure tests without a camera, car, or QNX license;
- a browser-side trigger-frame attachment whose JPEG digest and metadata are committed inside a signed C frame, plus an SVG telemetry timeline for the retained pre-roll and post-roll;
- an offline Web Crypto verifier plus a Node CLI that recompute captured payload hashes, visual attachments, every frame MAC, the event root, the manifest MAC, and the native sealer attestation;
- a guided seven-step proof and a chaos panel that kill the UI, flood the scheduler simulation, trigger impact and traffic-stop events, and run a frame-mutation challenge.

> **Status honesty:** the browser twin and all portable evidence tests pass. The native QNX build and runtime are also proven: a QNX SDP 8.0 `qcc` build of all seven target processes, a `mkqnximage` QEMU disk, a serial log showing QNX 8.0.0 running the recorder/sealer/capture/dashboard/HAM stack, HAM UI-kill restarts (new PID each time), a CPU-flood run with zero dropped frames, and two native event bundles that pass the independent verifier (a tampered copy is rejected). A second native run adds **real media binding** — capture hashes actual JPEG frame bytes, the recorder copies referenced media into each event bundle and records `media_<seq>=<name>:<sha256>` manifest lines, and the verifier's `mediaBinding` check re-hashes the files and rejects altered or missing media — plus **HAM supervision of the recorder itself** (a `kill -9` of the recorder is detected and restarted with a new PID). See [docs/PROOF.md](docs/PROOF.md) for the exact claim ledger and all artifacts.

## Why QNX, measured

This is not a dashboard that happens to run on QNX. The evidence path is a separate
`SCHED_FIFO` process reached by typed messages; the UI has no pointer into the ring; HAM
supervises the recorder and the dashboard.

| Measurement | Native QNX result |
|---|---|
| Frame ingress latency, 158 samples | p50 **0.73 ms**, p95 **1.26 ms**, max **1.98 ms** |
| Worst observed tail | **226 ms** once (restart/CPU-flood window), **0 frames dropped** |
| Frames recorded | **4,297** (last sequence 4,813) |
| CPU flood | 8 threads at 100%, **0 drops** |
| HAM UI kill | x5 in v2, x2 in v3; every result `RESTARTED_NEW_PID`; recording continued |
| HAM recorder kill | new PID; capture reconnected and kept writing |

The claim is sustained 30 fps ingress with zero drops under CPU stress, not sub-millisecond
actuation. Full method, failure-mode matrix and limits: [docs/WHY-QNX.md](docs/WHY-QNX.md).

## Download and run

The latest GitHub release contains both the complete source and an exact snapshot of the deployed static app. To run from source:

```bash
git clone https://github.com/NSEVEjk0/blackbox-dash.git
cd blackbox-dash
make check
python3 -m http.server 8080 --directory web
```

Open <http://127.0.0.1:8080>. The release page also includes standalone `.tar.gz` and `.zip` archives with SHA-256 checksums. The hosted copy requires no installation.

## Why this is not another dashcam

Most crash-recorder demos stop at “record a file after an impact.” BlackBox Dash makes the **evidence itself** the product:

| Ordinary dashcam | BlackBox Dash |
|---|---|
| Saves an editable file | Binds every captured payload and frame record into a chained HMAC structure |
| Starts recording when the incident happens | Locks 30–60 seconds of **retroactive pre-roll** for impact, panic, or a traffic stop |
| UI failure can stop the preview or recorder | The UI is a separate, HAM-supervised process with no pointer into the recorder ring |
| “Trust us, it was not edited” | Anyone can export a bundle, alter one byte, and watch an independent verifier reject it |
| Closing the app ends the evidence | The recorder owns the ring; UI death is a local fault, not an evidence fault |
| Evidence is a filename with no visual context | The browser twin binds the actual trigger-frame JPEG digest into a signed frame and exports an inspectable speed/G-force timeline |

The traffic-stop witness is deliberate: a fender-bender is not the only moment where a driver needs a reliable record of what happened *before* they reached for their phone. The pre-roll is already in RAM when the driver realizes the situation is escalating.

## Try it live

1. Open the [chaos lab](https://blackbox-dash.vercel.app).
2. Click **Run the 30-second proof**. The guide locks a traffic-stop witness, kills the UI during post-roll, runs the CPU-flood replay, seals the bundle, attempts a frame mutation, and opens the surviving evidence.
3. Inspect the trigger-frame JPEG, its bound SHA-256, the 60-second pre-roll divider, and the speed/G-force timeline in the evidence dialog.
4. Or drive it manually: trigger **Traffic-stop witness** or **Trigger 4.5G impact**, then click **Kill UI process** while the post-roll is sealing. The simulated dashboard disappears; the recorder keeps committing frames and the HAM replay restores the UI.
5. Click **Flood CPU 100%**. The page shows the scheduler load while the C engine continues to advance its sequence.
6. Click **Attempt evidence edit**. The mutation is rejected; the original bundle still verifies.
7. Download the bundle and open the [verifier](https://blackbox-dash.vercel.app/verifier.html). Challenge the clean sample, the tampered sample, and a bundle exported from your run.

The browser demo is a **digital twin**, not a QNX runtime: its camera feed and sensor ticks are synthetic. The attached trigger frame is a 640×360 JPEG snapshot rendered by the twin, not a real camera stream. Every sealed event still goes through the same C ring, SHA-256, HMAC, and manifest code that the QNX target compiles. The JPEG bytes are re-hashed by both independent verifiers and must match the signed frame payload; the image is not trusted merely because the UI displays it.

## Architecture

```text
                      QNX 8.0 target

  synthetic capture ──MsgSend──►  recorder (prio 45)
  (prio 30)                       named channel
                                  ring + trigger state
                                     │             │
                                     │             └── sealed frames.bin + manifest
                                     ▼
                              sealer (separate process)
                              typed seal message
                              attestation MAC ──► seal.txt

  dashboard ──status/control messages──► recorder
      │
      └── HAM CONDDEATH → restart /proc/boot/bb_dashboard

  bb_stress = unrelated CPU burners. It has no handle to the recorder ring.
```

### QNX-specific mechanisms

- **Microkernel process isolation:** capture, recorder, sealer, dashboard, HAM registrar, and stress are separate processes. The dashboard has no ring pointer.
- **Native message passing:** frame ingress and control are typed QNX messages; no cross-process shared file or lock is on the hot path.
- **Real-time priority:** recorder at `SCHED_FIFO` 45, capture at 30. The stress tool deliberately runs at ordinary priority.
- **HAM:** `ham_attach` + `CONDDEATH` + `ham_action_restart` supervises the dashboard process and restarts it after death.
- **Atomic publish:** native event bundles are written under a partial directory, fsynced, then renamed into the final event directory.
- **Traffic-stop pre-roll:** the 3,000-frame ring can lock the previous 60 seconds at 30 fps, with post-roll continuing after the trigger.

Both the dashboard and the recorder are HAM-supervised in this version (proven natively: UI-kill restarts and a recorder `kill -9` restart with a new PID). A recorder restart begins a fresh in-memory ring; HAM restores the process, not the pre-crash chain. Capture itself is not yet HAM-supervised. Production hardening is described in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#production-hardening).

## Evidence format

The browser export is JSON (`blackbox-dash-browser-twin/v2`). The native target writes `frames.bin`, `manifest.txt`, and `seal.txt`. Every frame MAC covers:

```text
HMAC(device_key,
     SHA-256("BBD1/FRAME/v1" ||
              previous_chain ||
              seq_le64 || timestamp_le64 ||
              payload_size_le32 || latency_le32 ||
              payload_sha256))
```

The next chain value is `SHA-256(previous_chain || frame_mac)`. The manifest MAC binds the event ID, trigger and seal timestamps, sequence window, counts, byte total, post-roll target, label, root, and initial chain. The native sealer then attests the manifest MAC and window with a separate `BBD1/QNX/SEAL/v2` MAC. Exact encodings are in [docs/evidence-format.md](docs/evidence-format.md).

In the browser twin, an incident can also carry a trigger-frame JPEG. Its SHA-256, MIME type, dimensions, and byte count are written into the payload of a preceding C frame, so the image digest inherits that frame's HMAC and chain position. The independent verifiers re-hash the attachment and require an exact match to the signed payload; missing, altered, or unreferenced attachments are rejected.

The browser verifier checks six things independently:

1. bundle schema;
2. sequence window and byte accounting;
3. captured payload digests and their bound visual attachments;
4. every frame MAC and chain link;
5. final event root;
6. signed event manifest.

The native verifier additionally checks the sealer attestation. The demo key is public and marked accordingly; production deployments must provision a protected per-device key.

## Build and test on this host

Requirements: `cc`, `clang` with the `wasm32` target, `make`, and Node 22+.

```bash
make check                 # C, ASan/UBSan, QNX stub links, WASM, two independent verifiers, native-format fixture, samples
make wasm                  # rebuild web/engine.wasm from core/
python3 -m http.server 8080 --directory web
# open http://127.0.0.1:8080
```

`make check` does not launch Chromium. The browser test below is a separate integration check.

Verify the included samples from the command line:

```bash
node tools/verify-bundle.mjs web/samples/clean.json
node tools/verify-bundle.mjs web/samples/tampered.json   # exits 1
```

Check that the static site, WASM MIME type, samples, and verifier assets are all being served correctly:

```bash
make test-site BASE_URL=http://127.0.0.1:8080/
```

For a production-style check, set `REQUIRE_HEADERS=1`. That also requires the CSP, `nosniff`, permissions policy, and WASM cache headers from `web/vercel.json`.

The browser test uses Chromium through the DevTools Protocol:

```bash
mkdir -p build/screenshots
chromium --headless=new --no-sandbox --disable-gpu \
  --remote-debugging-port=9222 --user-data-dir="$PWD/build/chrome-profile" about:blank
node tests/browser_test.mjs
```

It exercises boot, 60-second pre-roll, signed visual binding and adversarial image mutations, bundle export and verification, UI-kill recovery replay, CPU-flood replay, impact, panic, frame-mutation rejection, the guided proof, incident timeline, reset, mobile overflow, and both verifier samples. The failure controls are explicitly labeled simulations of the native design.

## Build for QNX 8.0

```bash
source ~/qnx800/qnxsdp-env.sh
make -C qnx check
make -C qnx all
```

The target binaries are `bb_capture`, `bb_recorder`, `bb_sealer`, `bb_dashboard`, `bb_ctl`, `bb_ham`, and `bb_stress`. The image helper and startup script live under `qnx/image/` and `qnx/startup/`. Full acquisition, QEMU, copy, chaos-test, and serial-log instructions are in [docs/QNX_SETUP.md](docs/QNX_SETUP.md) and [docs/CODELAB.md](docs/CODELAB.md).

Verify a native event directory after copying it back from QNX:

```bash
node tools/verify-native.mjs /path/to/event-dir --key-file device.key
```

## Repository map

```text
core/                 portable C ring, SHA-256, HMAC, manifest, attestation
qnx/src/              QNX processes and typed IPC
qnx/startup/          target boot sequence
qnx/image/            QSTI/QEMU image helpers
web/                  static digital twin, WASM engine, independent verifier
tools/                Node bundle verifiers and sample generator
tests/                C, WASM, native-format, and browser tests
docs/                 setup, codelab, proof, architecture, evidence format
```

## Continuous integration

[`.github/workflows/ci.yml`](https://github.com/NSEVEjk0/blackbox-dash/actions/workflows/ci.yml) runs the portable test matrix and the static site asset check on GitHub Actions. It does not claim a QNX build or run; that requires a licensed target toolchain and is tracked separately in [docs/PROOF.md](docs/PROOF.md).

## Limits

This is a research prototype, not certified legal evidence or a safety-certified automotive component. It does not yet prove native QNX timing, power-loss durability, or HAM recovery on this host. It uses synthetic capture data. A valid cryptographic result means a bundle is internally consistent under the supplied key; it does not prove the sensor itself was honest or that the key was not compromised.

The native media path binds eight bundled synthetic JPEG test frames (`qnx/media/`), not footage from a real camera — the hashing, chaining, bundling, and verifier checks are real, but the source imagery is synthetic. The browser twin exports synthetic JSON payloads so the payload-binding test is inspectable, plus a single synthetic JPEG trigger frame. It does not record full browser video. The sealer shares the device key with the recorder and is a process-isolation boundary, not independent key custody. HMAC is symmetric authentication, not a public-key signature. These limits are itemized in [docs/PROOF.md](docs/PROOF.md) and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

These limits are intentional and visible. The purpose of the project is to make the evidence path auditable, not to make a demo look more finished than it is.

## License

MIT. See [LICENSE](LICENSE).
