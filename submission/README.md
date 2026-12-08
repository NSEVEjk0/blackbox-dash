# Submission packet

This directory contains copy that can be adapted for Devpost. Start with [SUBMISSION_PACKET.md](SUBMISSION_PACKET.md), then use [DEVPOST.md](DEVPOST.md) and [DEMO_SCRIPT.md](DEMO_SCRIPT.md). It is not a substitute for native QNX evidence or the demo video required by the official rules.

## Entry

- **Project:** BlackBox Dash
- **Category:** Automotive & Mobility
- **Bonus targets:** Best Use of QNX-specific Technologies; Best Codelab/Tutorial
- **Tagline:** Evidence never blinks.
- **Hosted demo:** `https://blackbox-dash.vercel.app` (public Chromium flow and strict headers validated 2026-12-02)
- **Codelab:** `https://github.com/NSEVEjk0/blackbox-dash/blob/main/docs/CODELAB.md`
- **Repository:** `https://github.com/NSEVEjk0/blackbox-dash`
- **Downloads:** `https://github.com/NSEVEjk0/blackbox-dash/releases/latest`
- **Video:** https://shotstack-studio.vercel.app/final/BlackBox-Demo.mp4 (1:24)

## Short description

BlackBox Dash is a tamper-evident crash and traffic-stop recorder built for QNX 8.0. The evidence path is split into native QNX processes: capture sends typed messages to a `SCHED_FIFO` recorder, an isolated sealer attests a completed event, and HAM supervises the dashboard rather than the evidence chain. A 3,000-frame RAM ring preserves 30–60 seconds before impact or a traffic stop. Every frame binds its payload digest, metadata, and previous chain value into an HMAC chain; the sealed manifest and native seal attestation can be checked independently in the browser or with a Node CLI. A browser digital twin compiles the same portable C core to WebAssembly so judges can run a guided traffic-stop proof, inspect the pre-roll timeline and bound trigger-frame JPEG, kill the UI, flood the CPU, mutate evidence, and verify the rejection without camera hardware.

## Why it is different

- It does not stop at “save an MP4 after impact.” It treats the evidence record as the product.
- The pre-roll is explicitly designed for traffic stops and panic moments, not only collision detection.
- The exported payloads and trigger-frame JPEG are bound into the frame chain, not just named in a README.
- The sealed view reconstructs the incident timeline from authenticated telemetry rather than offering a generic success badge.
- An independent Web Crypto verifier and a separate Node verifier recompute the evidence rather than trusting the recorder UI.
- The browser twin is packaged as an honest, interactive proof surface with a visible tested/pending ledger.
- The codelab teaches the QNX-specific mechanisms directly: `name_attach`, `MsgSend`/`MsgReceive`, `SCHED_FIFO`, HAM `CONDDEATH`, typed process boundaries, and atomic publication.

## Evidence of QNX use to cite in the submission

- `qnx/src/bb_recorder.c`: named channel, message receive loop, `SCHED_FIFO` priority, event publication.
- `qnx/src/bb_capture.c`: `name_open` and `MsgSend` frame source at priority 30.
- `qnx/src/bb_sealer.c`: separate process with a typed seal message and attested `seal.txt` output.
- `qnx/src/bb_ham.c`: `ham_connect`, `ham_attach`, `ham_condition(CONDDEATH)`, and `ham_action_restart`.
- `qnx/src/bb_stress.c`: ordinary-priority CPU load with no evidence-path handle.
- `qnx/startup/blackbox.start`: target startup graph and HAM launch order.
- `qnx/image/build.sh` and `qnx/image/run-qemu.sh`: QEMU image/run path.
- `docs/CODELAB.md`, `docs/QNX_SETUP.md`, `docs/ARCHITECTURE.md`, and `docs/PROOF.md`.

## What is working now

- Portable C ring and HMAC/SHA-256 evidence core.
- Host tests, sanitizer tests, QNX-source stub link checks, WASM test, native-format fixture test, and sample verifier tests.
- Hosted browser twin with guided proof, pre-roll, impact, traffic stop, panic, kill-UI replay, CPU-load replay, trigger-frame binding, incident timeline, mutation rejection, export, reset, and mobile layout.
- Independent browser and Node verifiers.
- Native QNX source, startup script, QEMU image helper, and detailed setup/codelab.

## Blocking items before actual submission

1. Install a licensed QNX SDP 8.0 and boot QSTI/QEMU.
2. Run `make -C qnx all` with real `qcc` and save the output.
3. Run the native kill/UI, CPU-stress, trigger, export, and tamper sequence from `docs/CODELAB.md`.
4. Save `uname -a`, `pidin ar`, PID transitions, `bb_ctl status` before/after, serial log, and native verifier output under `docs/evidence/` with secrets redacted.
5. Publish the repository publicly with the MIT license visible in the About section.
6. Publish the codelab URL and record a public YouTube demo under three minutes that includes native QNX footage.
7. Update every “pending” claim in `docs/PROOF.md` and the hosted page only after the measured evidence exists.

Do not submit the hosted digital twin as evidence of native QNX execution.
