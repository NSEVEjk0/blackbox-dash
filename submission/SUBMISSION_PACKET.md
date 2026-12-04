# BlackBox Dash — submission packet

**Prepared:** 2026-12-02 UTC
**Release target:** `v0.9.0`
**Status:** hosted browser evidence path tested; native QNX execution and demo video still required before claiming the native track.

## Form-ready entry

**Title:** BlackBox Dash

**Tagline:** Evidence never blinks.

**Category:** Automotive & Mobility

**Bonus targets:** Best Use of QNX-specific Technologies; Best Codelab/Tutorial

**Short description:** BlackBox Dash is a tamper-evident crash and traffic-stop recorder designed for QNX 8.0. A 3,000-frame RAM ring preserves the 30–60 seconds before impact, panic, or a traffic stop. The browser digital twin runs the same portable C evidence core as WebAssembly, binds the trigger-frame JPEG and telemetry timeline into the signed frame chain, survives a UI-kill replay, and lets judges alter evidence and watch two independent verifiers reject it. The QNX target source uses typed message passing, `SCHED_FIFO`, HAM dashboard recovery, and an isolated sealer.

## Public links

| Destination | URL |
|---|---|
| Live chaos lab | https://blackbox-dash.vercel.app |
| Independent verifier | https://blackbox-dash.vercel.app/verifier.html |
| GitHub repository | https://github.com/NSEVEjk0/blackbox-dash |
| Codelab | https://github.com/NSEVEjk0/blackbox-dash/blob/main/docs/CODELAB.md |
| Releases and downloads | https://github.com/NSEVEjk0/blackbox-dash/releases/latest |
| Proof and claim ledger | https://github.com/NSEVEjk0/blackbox-dash/blob/main/docs/PROOF.md |

## Verified now

| Area | Result | Evidence |
|---|---|---|
| Portable C core | PASS | `validation/make-check.log` |
| ASan + UBSan | PASS | `validation/make-check.log` |
| Seven QNX source translation units | PASS as host-stub links | `validation/make-check.log` |
| WASM build and deterministic tests | PASS | `validation/make-check.log` |
| Native-format fixture and mutation checks | PASS | `validation/make-check.log` |
| Clean and tampered samples | PASS / expected rejection | `validation/independent-verifier-samples.log` |
| Local browser flow | PASS | `validation/local-browser-test.log` |
| Downloaded production app | PASS | `validation/downloaded-web-browser-test.log` |
| Production browser flow | PASS | `validation/production-browser-test.log` |
| Production headers and MIME | PASS | `validation/production-site-check.log` |
| Downloaded web assets match local build | PASS | `validation/downloaded-web-sha256.txt` |

The browser suite covers boot, 60-second pre-roll, visual binding, export, UI-kill/HAM replay, CPU-flood replay, impact, panic, tamper rejection, guided proof, incident timeline, reset, mobile, responsive tablet widths, and both verifier samples.

## Downloads to publish

- `BlackBox-Dash-source-v0.9.0.tar.gz`
- `BlackBox-Dash-source-v0.9.0.zip`
- `BlackBox-Dash-web-v0.9.0.tar.gz`
- `BlackBox-Dash-web-v0.9.0.zip`
- `SHA256SUMS.txt`

The web archive is an exact snapshot of the deployed static app. The source archive includes the QNX target source, codelab, tests, proof ledger, validation logs, screenshots, and Devpost/demo copy.

## Required before final Devpost submission

1. Install a licensed QNX SDP 8.0 and boot QSTI in QEMU.
2. Run `make -C qnx all` with real `qcc` and save the output.
3. Capture the native process graph, dashboard PID before/after `bb_ctl killui`, recorder status across the kill, CPU-stress status, a native event bundle, and a rejected tampered copy.
4. Update `docs/PROOF.md` and the hosted proof section only with measured native evidence.
5. Record the public sub-three-minute YouTube demo using `DEMO_SCRIPT.md`, including native QNX footage.
6. Add the YouTube URL to the Devpost submission.

## Honest limitations

- Native QNX build, HAM recovery (UI + recorder), zero-drop capture under CPU stress, and real media binding are proven on this host under QNX SDP 8.0 + QEMU (see `docs/PROOF.md`). Power-loss survival and hardware-grade timing are not claimed.
- The native media binding uses eight bundled synthetic JPEG test frames, not footage from a real camera; the browser trigger image is a synthetic 640×360 canvas JPEG. The hashing, chaining, bundling, and verifier checks are real; the source imagery is synthetic.
- The demo key is public. HMAC is symmetric authentication, not a public-key signature or secure hardware custody.
- Capture itself is not HAM-supervised; a capture death stops new frames until a restart policy is added.

Do not represent the hosted browser twin as native QNX footage.
