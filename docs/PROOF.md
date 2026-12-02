# Proof and claim ledger

**Snapshot:** 2026-12-02 UTC
**Host:** Ubuntu, Linux 7.0.0 x86_64, Node 22.23.3, Clang 21.1.8, Chromium 158
**CI:** portable suite succeeds on clean Ubuntu 24.04 with distribution Clang 18.1.8
**QNX status:** native build and runtime are **not yet proven on this host**

**Repository:** <https://github.com/NSEVEjk0/blackbox-dash>
**Release downloads:** <https://github.com/NSEVEjk0/blackbox-dash/releases/latest>

This page separates what the repository demonstrates today from what still requires a licensed QNX SDP and QSTI/QEMU run. A judge should be able to challenge the work with the commands below.

## Status at a glance

| Area | Status | What was actually exercised |
|---|---|---|
| SHA-256 and HMAC | **Verified** | NIST-style known-answer vectors in `tests/test_core.c` |
| Portable evidence core | **Verified** | Ring, pre-roll, post-roll, sequence gaps, eviction, event sealing, mutation rejection |
| Sanitizers | **Verified** | ASan + UBSan build and run |
| WASM build | **Verified** | `web/engine.wasm` compiled from `core/` by the Makefile |
| Clean-runner CI | **Verified** | GitHub Actions runs the portable suite on Ubuntu 24.04 and Clang 18.1.8 |
| Browser C engine | **Verified** | Headless Chromium boot, ingest, sealing, export, mutation, reset |
| Guided browser proof | **Verified** | Seven-step traffic-stop run covering UI-kill replay, CPU-load replay, sealing, evidence inspection, timeline rendering, and mutation rejection |
| Trigger-frame visual binding | **Verified** | 640×360 synthetic JPEG hashed at trigger; digest and metadata bound into a signed C frame; both independent verifiers reject altered, missing, unreferenced, or metadata-mismatched attachments |
| Independent Web Crypto verifier | **Verified** | Six checks; clean sample accepted; tampered sample rejected |
| Node verifier | **Verified** | Separate implementation; agrees with the browser verifier on the same bundle |
| Native bundle verifier | **Verified** | Host-generated native-format fixture accepted; frame/manifest/seal mutations rejected |
| QNX source layout | **Present** | Native IPC, HAM, priority, image, startup, and control source |
| QNX source link check | **Host stub only** | All seven target translation units link against test stubs; this is not a `qcc` build |
| Native QNX build | **Pending** | No QNX SDP, `qcc`, `mkqnximage`, or QSTI image on this VPS |
| Native QNX runtime | **Pending** | No serial log, PID transition, or native bundle from QNX |
| Zero-drop under QNX CPU stress | **Not claimed** | Needs a target run with captured status before and after stress |
| HAM recovery on QNX | **Not claimed** | HAM source exists; no native PID-death/restart evidence yet |
| Power-cut durability | **Not claimed** | Atomic-publish design exists; no power-loss test yet |
| Legal admissibility | **Not claimed** | Prototype cryptography and chain-of-custody are not a legal certification |

## Reproduce the verified portion

Requirements: a C11 compiler, Clang with the `wasm32` target, GNU Make, and Node 22 or newer.

```bash
make check
```

Observed result on the snapshot host:

```text
core tests: ok
core tests: ok
qnx stub link check: bb_recorder
qnx stub link check: bb_sealer
qnx stub link check: bb_capture
qnx stub link check: bb_dashboard
qnx stub link check: bb_ctl
qnx stub link check: bb_ham
qnx stub link check: bb_stress
wasm tests: ok (40 frames, root 403442925da2…)
native bundle tests: ok (35 frames, event 4774453532210233345)
BUNDLE VERIFIED
tampered sample rejected as expected
all checks: ok
```

`make check` covers:

- `tests/test_core.c` on the host and under ASan/UBSan;
- compile/link checks for every QNX translation unit using host-side stubs;
- a WebAssembly rebuild and `tests/test_wasm.mjs`;
- the host-generated native fixture in `tests/export_native_fixture.c` and its independent verifier tests;
- the committed clean and tampered browser samples.

The browser test is separate because it requires a running static server and Chromium:

```bash
python3 -m http.server 8080 --directory web &
chromium --headless=new --no-sandbox --disable-gpu \
  --remote-debugging-port=9222 --user-data-dir="$PWD/build/chrome-profile" about:blank &
node tests/browser_test.mjs
```

Observed result:

```text
browser tests: ok (boot, pre-roll, visual binding, export, kill/HAM, CPU flood, impact, panic, tamper, guided proof, timeline, reset, mobile, responsive, verifier)
```

The browser test performs real DOM interaction through the Chrome DevTools Protocol. It exports a real bundle, verifies it with both verifier implementations, mutates the attachment bytes, removes a referenced attachment, adds an unreferenced attachment, and changes attachment metadata. Each adversarial case is rejected. It also checks desktop, tablet, and mobile overflow and confirms the public GitHub and release links are present. It does not prove that Chromium has real-time scheduling, and the page does not claim that it does.

## Hosted deployment

Production URL: <https://blackbox-dash.vercel.app/>
Verifier: <https://blackbox-dash.vercel.app/verifier.html>

On 2026-12-02, the static `web/` build was deployed to the existing Vercel project and the following checks were run against the public alias, not a local server:

```text
BLACKBOX_APP_URL=https://blackbox-dash.vercel.app/ node tests/browser_test.mjs
browser tests: ok (boot, pre-roll, visual binding, export, kill/HAM, CPU flood, impact, panic, tamper, guided proof, timeline, reset, mobile, responsive, verifier)

BASE_URL=https://blackbox-dash.vercel.app/ REQUIRE_HEADERS=1 make test-site
site check: ok (https://blackbox-dash.vercel.app/, headers enforced)
```

The production response served `Content-Type: application/wasm` for `engine.wasm` and included the configured CSP, `nosniff`, referrer policy, permissions policy, and HSTS headers. This validates the hosted digital twin and verifier only; it is not QNX execution evidence.

The [`portable-ci` workflow](https://github.com/NSEVEjk0/blackbox-dash/actions/workflows/ci.yml) also installs the distribution Clang toolchain on a clean Ubuntu 24.04 runner and executes `make check` plus the static site check. This catches portable-compiler behavior that can differ from the Clang 21 snapshot host.

## Trigger-frame visual binding

At trigger time, the browser twin renders a 640×360 JPEG of the synthetic dashcam canvas. It hashes those exact bytes with Web Crypto, then immediately ingests a C evidence frame whose JSON payload contains `visual_sha256`, `visual_mime`, `visual_width`, `visual_height`, and `visual_bytes`. The event is triggered only after that anchor frame is committed, so the anchor is inside the retained event window and inherits the ordinary frame MAC and rolling chain.

The exported `visual_evidence` entry contains the JPEG base64 bytes plus the same sequence and metadata. The verifier must re-hash the decoded JPEG, find the referenced frame, parse its signed payload, and require the digest, MIME type, dimensions, and byte count to match. It must also fail when a referenced attachment is absent or when an unreferenced attachment is present. The byte-level contract is documented in [evidence-format.md](evidence-format.md#visual-evidence-attachment-browser-v2).

The current tests exercise the happy path in both independent verifiers and four failure cases: changed JPEG bytes, missing attachment, unreferenced attachment, and changed image dimensions. All four are rejected. This proves that the exported image bytes are the bytes committed inside the authenticated frame payload. It does **not** prove that a real camera produced the image, that the image depicts a real incident, or that the synthetic browser scene is native capture.

## Verify the sample bundles directly

```bash
node tools/verify-bundle.mjs web/samples/clean.json
node tools/verify-bundle.mjs web/samples/tampered.json
```

Observed results:

```text
PASS  format
PASS  sequenceMetadata
PASS  payloadDigests
PASS  frameChain
PASS  eventRoot
PASS  manifestMac
BUNDLE VERIFIED
```

```text
PASS  format
PASS  sequenceMetadata
FAIL  payloadDigests
PASS  frameChain
PASS  eventRoot
PASS  manifestMac
      payload digest mismatch at frame #25
BUNDLE REJECTED
```

The tampered sample changed the payload text while retaining the original digests and MACs. The verifier recomputes the payload hash independently and rejects it.

## Verify the native-format fixture

The native fixture is generated by host C code. It is useful for testing the parser and canonical MAC encoding, but it is **not** evidence of a QNX run.

```bash
make build/export_native_fixture
mkdir -p build/native-proof
event_dir=$(./build/export_native_fixture build/native-proof)
node -e 'require("fs").writeFileSync("build/native-proof/device.key", Buffer.from("BBD1/QNX/EVIDENCE/2026-12-02/DEM","ascii"))'
node tools/verify-native.mjs "$event_dir" --key-file build/native-proof/device.key
```

Observed fixture values:

```text
event_id=4774453532210233345
frame_count=35
first_seq=71
last_seq=105
chain_root=858c08f4d12b8bebead63fa73f1a7cabb2e38b0ffbf33f0fab27718aad8e2dc5
manifest_mac=80916766a598c018d34d391dc86feb4c131ef8dddfee0824a715176e219b1a0f
attestation_mac=59c0cc5e7ed013658c97b7199500134188ce86f340f9b213544260f6fc4635d8
NATIVE BUNDLE VERIFIED
```

The test then flips one byte in `frames.bin`, changes the manifest label, and changes the attestation MAC. Each mutation is rejected by the appropriate check.

## QNX evidence that is still missing

No `qcc`, `mkqnximage`, QNX image, or myQNX/QSTI license was available in this environment. The official QSTI QEMU guide requires a free QNX SDP 8.0 license obtained through a myQNX account and QNX Software Center; attempting to represent a host-stub link as a target build would be false.

The following must be captured before making a native claim or submitting to the hackathon:

1. `qcc --version` and complete `make -C qnx all` output.
2. QNX `uname -a` showing QNX 8.0.x on x86_64 QEMU.
3. `pidin ar` showing `bb_capture`, `bb_recorder`, `bb_sealer`, `bb_dashboard`, and `ham`.
4. `bb_ctl status` before and after triggering a traffic-stop or impact event.
5. Dashboard PID before `bb_ctl killui`, then a different PID after HAM restart, plus a recorder sequence value that advances across the kill.
6. `bb_ctl stress` followed by status output; report actual gaps and measured conditions, not a desired result.
7. A native event directory copied from QNX and a successful `node tools/verify-native.mjs` output using its real device key.
8. A tampered copy of that native event rejected by the same verifier.
9. A serial log that ties the above commands together.

Use [QNX_SETUP.md](QNX_SETUP.md) and [CODELAB.md](CODELAB.md). Do not use the browser screenshots as a substitute for these artifacts.

## What the browser twin actually shares with QNX

The browser and native target link the same files:

- `core/blackbox_core.c`
- `core/bb_sha256.c`
- `core/blackbox_core.h`
- `core/bb_sha256.h`

The browser supplies synthetic payload bytes, hashes them with SHA-256 in the WASM bridge, and calls the exported C `bb_ingest_frame`. The browser UI controls trigger the C ring and sealing state machine. The browser verifier is a separate JavaScript implementation using Web Crypto.

The browser does **not** share the QNX kernel, scheduler, message transport, HAM daemon, filesystem, or camera driver. Its kill and CPU-flood buttons are labeled as scenario injections in the page and test harness. They are not native QNX measurements.

## Artifact fingerprints

Fingerprints from the snapshot host after the verified run:

```text
412a693ae0053d05aaad00abf2e6594d7fbd301acb2fd52858b9515c243245b4  web/engine.wasm
9beb91b0483fb35cadead4965ef322be6171fe82ca616a76883bb89c114d5477  core/blackbox_core.c
3640da7d7e543e226d520e7ab4ba17fc87a8ba51c38a100bd78d1684a1260840  core/bb_sha256.c
19ee3b917964fd88eaacdc0b58077e166cef30de864e1065a475303a42779ece  core/bb_wasm_runtime.c
a7d96da9b09568b0c4d83443e95d3f27767ca54615ec78bd2d25f692b3f8886b  web/samples/clean.json
8392fc2cb62cefcb3cdd78cc751e84319dffd62e2d5a5db8c691a7daa4d36bfb  web/samples/tampered.json
08d682a70e97f3c2a442af82a20746ed83750f6f50b8b06803611f970905d4ac  web/app.js
48b14d645eb0f330656d0ff3c93426b2570122ef1f51795f1e63883e0e7f6402  web/index.html
b8f040ef143b9361cc9c1d60e57c405f782bcd600a6f429d65ad69e6c1c02cea  web/styles.css
b40eab2cd61a6350efa5204c962e092fefd7eef2bf82352f26f466e6e80e469c  web/og-image.png
afff3ff9ad01253feddd8edd340b1ddaa2f8ab93dfaf0d70107fc3c4cfa7af4d  web/verifier.js
2227d8c768e1be06e21b46bdf42c60c43c261fd882a92cd15b62ea10150e47d9  web/verifier-app.js
e229feffa816c1e2bde8e7e9b81aa3d64b79da2d99b55c7df6851517b7955553  web/verifier.html
aed8ac31241ea56bad27128a67e7700cd0b34b82ba6ed3931cf04ecd2b575de5  tools/verify-bundle.mjs
dbbdcbd1703c90b9f7d6acd6ebad2999f850b7c891f9267e3f72a5ab3d90050d  tools/check-site.mjs
3122076b38900aa6231e49e8e17e55808cb53790e9178446ba3e3e4da9008354  tests/browser_test.mjs
```

These hashes identify the artifacts used for this proof snapshot. A later edit invalidates them; rerun the commands and update this page rather than assuming the old result.

## Honest limitations

- The demo key is public and therefore cannot authenticate against a motivated forger.
- The browser's synthetic sensor values are not real vehicle data.
- The browser trigger image is a synthetic 640×360 canvas JPEG, not retained camera video; the native capture path does not produce this attachment yet.
- The native capture source currently uses synthetic digests and does not retain real camera media in `frames.bin`.
- HMAC is symmetric authentication, not a public-key signature. The verifier must possess the same device key.
- The sealer is a separate process with a narrower message type, but it shares the device key with the recorder and trusts the manifest values it receives.
- The dashboard is HAM-supervised in source; the recorder is not. A recorder crash is a known single point of failure.
- Atomic rename/fsync reduces torn-file risk; it does not prove Power-Safe filesystem behavior or power-cut survival.
- The browser fault controls are deterministic UI scenario injections, not a real-time benchmark.

These are deliberate disclosure choices. The project is more defensible with a smaller, testable claim than with a fabricated native screenshot.
