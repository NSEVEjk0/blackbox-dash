# BlackBox Dash — submission packet

**Prepared:** 2026-12-02 UTC
**Release target:** `v0.9.0`
**Status:** native QNX 8.0 build, QEMU boot, HAM recovery, zero-drop capture and media-bound evidence are recorded (see `docs/PROOF.md` and `docs/evidence/`); the final hosted deployment and the demo video remain.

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
| Seven QNX targets | PASS as host-stub links and with QNX SDP 8.0 `qcc` 12.2.0 | `validation/make-check.log`; `docs/evidence/qcc-version.txt` |
| Native QNX boot | PASS | QNX 8.0.0 in QEMU; `docs/PROOF.md` native section |
| HAM UI + recorder recovery | PASS | new PIDs after kills; `docs/PROOF.md` |
| Native media binding | PASS | `docs/evidence/native-v2/` bundles + `verification.txt` |
| Zero-drop capture under CPU flood | PASS | `docs/PROOF.md` |
| WASM build and deterministic tests | PASS | `validation/make-check.log` |
| Native-format fixture and mutation checks | PASS | `validation/make-check.log` |
| Clean and tampered samples | PASS / expected rejection | `validation/make-check.log` |
| Local browser flow | PASS | see `docs/PROOF.md` (browser suite summary) |
| Downloaded production app | PASS | `validation/downloaded-web-sha256.txt` |
| Production browser flow | PASS | see `docs/PROOF.md` (hosted deployment section) |
| Production headers and MIME | PASS | see `docs/PROOF.md` (hosted deployment section) |
| Downloaded web assets match local build | PASS | `validation/downloaded-web-sha256.txt` |

The browser suite covers boot, 60-second pre-roll, visual binding, export, UI-kill/HAM replay, CPU-flood replay, impact, panic, tamper rejection, guided proof, incident timeline, reset, mobile, responsive tablet widths, and both verifier samples.

## Downloads to publish

- `BlackBox-Dash-source-v0.9.0.tar.gz`
- `BlackBox-Dash-source-v0.9.0.zip`
- `BlackBox-Dash-web-v0.9.0.tar.gz`
- `BlackBox-Dash-web-v0.9.0.zip`
- `SHA256SUMS.txt`

The web archive is an exact snapshot of the deployed static app. The source archive includes the QNX target source, codelab, tests, proof ledger, validation logs, screenshots, and Devpost/demo copy.

## Remaining before Devpost

1. Deploy the final web build to production.
2. Record the sub-three-minute video using `DEMO_SCRIPT.md`, including native QNX footage.
3. Publish the release archives and add the video URL to the Devpost form.

## Honest limitations

- Native QNX build, HAM recovery (UI + recorder), zero-drop capture under CPU stress, and real media binding are proven on this host under QNX SDP 8.0 + QEMU (see `docs/PROOF.md`). Power-loss survival and hardware-grade timing are not claimed.
- The native media binding uses eight bundled synthetic JPEG test frames, not footage from a real camera; the browser trigger image is a synthetic 640×360 canvas JPEG. The hashing, chaining, bundling, and verifier checks are real; the source imagery is synthetic.
- The demo key is public. HMAC is symmetric authentication, not a public-key signature or secure hardware custody.
- Capture itself is not HAM-supervised; a capture death stops new frames until a restart policy is added.

Do not represent the hosted browser twin as native QNX footage.
