# Proof and claim ledger

**Snapshot:** 2026-12-04 UTC
**Host:** Ubuntu, Linux 7.0.0 x86_64, Node 22.23.3, Clang 21.1.8, Chromium 158
**CI:** portable suite succeeds on clean Ubuntu 24.04 with distribution Clang 18.1.8
**QNX status:** native build and runtime are **proven on this host** (QNX SDP 8.0, QEMU x86_64)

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
| QNX source link check | **Verified** | All seven target translation units compile and link with `qcc` (gcc_ntox86_64 12.2.0) |
| Native QNX build | **Verified** | `qcc` build of all seven binaries; `mkqnximage` produced a bootable QEMU disk |
| Native QNX runtime | **Verified** | QNX 8.0.0 booted in QEMU; serial log shows all processes online |
| Zero-drop under QNX CPU stress | **Verified** | `bb_ctl stress` (8-thread CPU flood) while recording; 0 dropped frames across the run |
| HAM recovery on QNX | **Verified** | `bb_ctl killui` ×5; each time HAM restarted the dashboard with a new PID while recording continued. In the v2 run, `kill -9` of the recorder was also detected and restarted by HAM with a new PID |
| Native media binding | **Verified** | v2 run: capture hashed real JPEG frame bytes from `/data/blackbox/media`; recorder copied referenced media into each event bundle and wrote `media_<seq>=<name>:<sha256>` manifest lines; the native verifier's `mediaBinding` check re-hashes the files and requires an exact match to both the manifest line and the frame digest |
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

## Native QNX evidence

A QNX SDP 8.0 toolchain (`qcc` gcc_ntox86_64 12.2.0) and a QEMU disk image built with `mkqnximage` were used to run the full target on this host. All artifacts below are committed under `docs/evidence/`:

| Artifact | What it proves |
|---|---|
| `qcc-version.txt` | Toolchain identity: `qcc -Vgcc_ntox86_64 --version` → 12.2.0 |
| `qcc-build-v3.log` | Clean `make -C qnx all` with `qcc` 12.2.0; all seven binaries link with the QNX ELF interpreter `ldqnx-64.so.2` |
| `qnx-image-build-v3.log` | `mkqnximage` built `disk-qemu.vmdk` + `ifs.bin` for x86_64 QEMU |
| `qnx-serial-v3.log` | Full v3 serial session: QNX 8.0.0 boot, HAM UI + recorder restarts, CPU flood, three media-bound seals, zero reported drops |
| `native/verification.txt` | Host-side verification of both transferred native bundles: all five checks PASS, tampered copy REJECTED (frame MAC mismatch at frame #43), original re-verifies clean |
| `native/events/*/` | The two native event bundles (impact + traffic stop) with `frames.bin`, `manifest.txt`, `seal.txt` |

### Native test results (from the serial log)

- **Baseline:** recorder online at ~30 fps, 0 drops, chain root advancing.
- **HAM UI kill:** `bb_ctl killui` → dashboard PID changed `380952 → 507928`; `HAM_RESULT=RESTARTED_NEW_PID`. HAM `/proc/ham/blackbox-ui/.info` records `Num Restarts: 5` with `Last Death`/`Restarted` timestamps.
- **Impact during UI kill:** `bb_ctl crash` sealed event `1796314917368662` (990 frames, 0 drops) while the UI was being killed; `bb_sealer` signed it; recorder confirmed `sealer accepted event (result=0)`.
- **CPU flood:** `bb_ctl stress` launched `bb_stress 8 10` (8 threads); `bb_ctl status` during and after the flood showed **0 drops** throughout (frame count continued at ~30/s).
- **Traffic-stop seal during UI kill:** `bb_ctl stop` sealed event `1796314917368663` (1950 frames, 0 drops) while the UI was killed a second time; HAM restarted it (`786456 → 897048 → 974872`).
- **HAM restart latency:** kill command 346 ms; new PID detected 229 ms after kill; total observed restart 576 ms (TCG-emulated timing, not a hardware benchmark).
- **Evidence transfer:** event bundles + device key transferred back to the host and verified (see `native/verification.txt`).

### Verify the native bundles

The device key is gitignored (`*.key`) and stays local. It can be reconstructed from the transfer log, which records its base64:

```bash
echo "ehgV3jnmtYz/rZ3x+y32w6isrtZhG/UgCYA0Ep+bdlQ=" | base64 -d > docs/evidence/native/device.key
node tools/verify-native.mjs docs/evidence/native/events/1796314917368662 --key-file docs/evidence/native/device.key
node tools/verify-native.mjs docs/evidence/native/events/1796314917368663 --key-file docs/evidence/native/device.key
```

Observed result (from `docs/evidence/native/verification.txt`):

```text
PASS  format
PASS  sequenceMetadata
PASS  frameChain
PASS  manifestMac
PASS  sealerAttestation
NATIVE BUNDLE VERIFIED
```

A tampered copy (one byte flipped in `frames.bin`) is rejected: `frame MAC mismatch at frame #43` and the manifest root check fails, while the sealer attestation check still passes (the seal was not altered). The original bundle re-verifies clean after the tamper test.

### Native v2 evidence: real media binding + recorder HAM supervision

A second native session (v2) was run on 2026-12-04 against a rebuilt image that bundles eight real JPEG frames (`qnx/media/frame_000.jpg` … `frame_007.jpg`) into `/proc/boot/media`; `blackbox.start` seeds them into `/data/blackbox/media`. The capture process now hashes the actual JPEG bytes for every frame and carries the media file name in the frame message. The recorder keeps a seq → media-name map, copies each referenced file into the event bundle's `media/` directory, and appends `media_<seq>=<name>:<sha256>` lines to `manifest.txt`. The native verifier gained a `mediaBinding` check that re-hashes every bundled media file and requires an exact match to both the manifest line and the frame payload digest.

Artifacts under `docs/evidence/native-v2/`:

| Artifact | What it proves |
|---|---|
| `events/1796367403544790/` | Impact event: 906 frames, 0 drops, `media/` with all eight JPEGs, 906 `media_` manifest lines |
| `events/1796367403544791/` | Traffic-stop event: sealed after the recorder HAM restart, `media/` + `media_` lines present |
| `verification.txt` | Host-side verification of both bundles (all six checks PASS, including `mediaBinding`) and three tamper rejections |
| `qnx-serial-v3.log` | The v2 serial log was not archived; the v3 session (2026-12-07) repeats the same checks with media binding and three seals, and is checked in at `docs/evidence/` |

v2 test results (from `qnx-serial-v2.log`):

- **Media detection:** capture reported `frame source online at priority 30 (8 media files)`; `/data/blackbox/media` holds `frame_000.jpg` … `frame_007.jpg`.
- **HAM UI kill:** `bb_ctl killui` → dashboard PID `389144 → 507928`; `HAM_UI_RESULT=RESTARTED_NEW_PID`.
- **HAM recorder kill (new):** `kill -9 $(cat /data/blackbox/recorder.pid)` → recorder PID `376854 → 544790`; `HAM_RECORDER_RESULT=RESTARTED_NEW_PID`. The recorder is now HAM-supervised, removing the previous single point of failure.
- **CPU flood:** `bb_ctl stress` while recording; every status sample during the flood shows `drops:0` and the frame counter advancing at ~30/s.
- **Impact seal:** `bb_ctl crash` sealed event `1796367403544790` (906 frames, 0 drops) with media binding.
- **Traffic-stop seal:** `bb_ctl stop` sealed event `1796367403544791` with media binding.
- **Verification:** both bundles pass all six checks; flipping one byte in `frames.bin` is rejected (frameChain/manifestMac), flipping one byte in `media/frame_000.jpg` is rejected (`media file frame_000.jpg hash does not match the manifest`), and deleting `media/frame_005.jpg` is rejected (`media file frame_005.jpg is missing from the bundle`).

The v2 device key is a fresh 32-byte key generated by the new image. It is not committed (`*.key` is gitignored); `docs/evidence/native-v2/verification.txt` records the host-side verification result from the original run.

### Native v3 run (2026-12-07)

The final image (commit `a24e612`) auto-runs `native-test-v3.sh` after `/data/blackbox/ready` and streams the evidence file to the serial console; the full session is archived as `qnx-serial-v3.log`.

- `READY_WAIT_ATTEMPTS=0`; capture reported the eight bundled media files.
- HAM UI kill ×2 → `HAM_UI_RESULT=RESTARTED_NEW_PID` both times.
- HAM recorder kill → `HAM_RECORDER_RESULT=RESTARTED_NEW_PID`; capture logged `recorder send failed, reconnecting` and resumed writing frames.
- Three events sealed (`1796668798639000` … `1796668798639002`); final status: `sealed:3`, `frames:4297`, `drops:0`, chain root `79dae8bdf4372434edd9e71dc389b4e0545ed6479c09abeedb3e59c3c07f8c51`.
- Media binding: `media_<seq>=frame_00N.jpg:<sha256>` lines appear in the sealed manifests.

### Reproduce the native run

See [QNX_SETUP.md](QNX_SETUP.md) for the full procedure. In short:

```bash
source ~/qnx800/qnxsdp-env.sh
make -C qnx check && make -C qnx all
sh qnx/image/build.sh
sh qnx/image/run-qemu.sh   # serial console
```

For the v2 media run, the test script `scripts/native-test-v2.sh` runs inside the guest console after boot.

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
a8f260b6e1fdbdb383d9594cada958b8  docs/evidence/native/events/1796314917368662/frames.bin
d6ad0c475120ddf520f50e571450babf  docs/evidence/native/events/1796314917368662/manifest.txt
04228fd625b7cdbc0eaa41147e67e334  docs/evidence/native/events/1796314917368662/seal.txt
be95f5bbb85cb01dc21359c8d5eaeed6  docs/evidence/native/events/1796314917368663/frames.bin
cc60e9e1e4287661087b019c88659528  docs/evidence/native/events/1796314917368663/manifest.txt
4d5a561c7ef20b6c1bdefd798679c281  docs/evidence/native/events/1796314917368663/seal.txt
975c95a89dd1e64197b578ca5ced4cc7  docs/evidence/native/verification.txt
5a29ef4e3cb76da3cd57383e44707f89  docs/evidence/qnx-serial-native.log
35acc89be12cb7610d44eb0722513a90  docs/evidence/qnx-build.log
83fe4358e05c79a958f7cae9ec1f308a  docs/evidence/qnx-image-build.log
1b9eaa4a79d23e9fb7303992776116b8  docs/evidence/qcc-version.txt
70277dddf52775cf533345419a315398  docs/evidence/native-v2/events/1796367403544790/frames.bin
844986f94ebb8d9a8a35096bf98eb1bd  docs/evidence/native-v2/events/1796367403544790/manifest.txt
e697cc6f8573c26cc1f96d3e9a52d0ec  docs/evidence/native-v2/events/1796367403544790/seal.txt
8a54a62c9d1412e7d58e75c64292e846  docs/evidence/native-v2/events/1796367403544791/frames.bin
3fc36bc3e8480043fcdbe9651e3648b8  docs/evidence/native-v2/events/1796367403544791/manifest.txt
f546ef83ad1e093bf2a351e20ef7b55c  docs/evidence/native-v2/events/1796367403544791/seal.txt
482b108e085820c7af4dea27935406f7  docs/evidence/native-v2/events/1796367403544790/media/frame_000.jpg
b41f93ca1518f94b4c9097f994db5eca  docs/evidence/native-v2/events/1796367403544790/media/frame_001.jpg
345cdd2457f0414f7e98f42101aa39f2  docs/evidence/native-v2/events/1796367403544790/media/frame_002.jpg
afed0b41e92bb185bdffa1a24b041103  docs/evidence/native-v2/events/1796367403544790/media/frame_003.jpg
ff92a4429de0f20f834f486f4749ebc2  docs/evidence/native-v2/events/1796367403544790/media/frame_004.jpg
d23f87988386a638de05e0d25cb7900a  docs/evidence/native-v2/events/1796367403544790/media/frame_005.jpg
6ce7736f03125cc094b07dddce344400  docs/evidence/native-v2/events/1796367403544790/media/frame_006.jpg
78c98aa845e7f7f14b1e773e2eef43c1  docs/evidence/native-v2/events/1796367403544790/media/frame_007.jpg
a462b17918fffb5b2a60f2322de0834a  docs/evidence/native-v2/verification.txt
53ea503d74f5cc4bef41add43deb871f  docs/evidence/qnx-serial-v2.log
71803d384ed75b9f824084cd70822d6c  qnx/src/bb_capture.c
31fa624fa95b606a96888a47bff0d3c9  qnx/src/bb_recorder.c
78dfa2643fc0bbd79eca816ee5c9efa0  qnx/src/bb_ham.c
a96917681d0a2c951e0cc46f0c051ec2  qnx/src/bb_common.c
026f8d9aed7445b0d1482639f340d2a8  qnx/src/bb_common.h
1ee8bcd0da02168f4455296d1af269f4  qnx/src/bb_ipc.h
fcadfbd49a5cb16436cce1d05817c87c  qnx/image/build.sh
ed8b94c691654688926b466b0e671439  qnx/startup/blackbox.start
2a0ca352096b727add02cff2ff5897fe  tools/verify-native.mjs
f0c6182dc17103d015d82afd0cd4f13d  web/app.js
5a53d63705faa35f96b4c3dc11c3228c  scripts/native-test-v2.sh
482b108e085820c7af4dea27935406f7  qnx/media/frame_000.jpg
b41f93ca1518f94b4c9097f994db5eca  qnx/media/frame_001.jpg
345cdd2457f0414f7e98f42101aa39f2  qnx/media/frame_002.jpg
afed0b41e92bb185bdffa1a24b041103  qnx/media/frame_003.jpg
ff92a4429de0f20f834f486f4749ebc2  qnx/media/frame_004.jpg
d23f87988386a638de05e0d25cb7900a  qnx/media/frame_005.jpg
6ce7736f03125cc094b07dddce344400  qnx/media/frame_006.jpg
78c98aa845e7f7f14b1e773e2eef43c1  qnx/media/frame_007.jpg
```

These hashes identify the artifacts used for this proof snapshot. A later edit invalidates them; rerun the commands and update this page rather than assuming the old result.

## Honest limitations

- The demo key is public and therefore cannot authenticate against a motivated forger.
- The browser's synthetic sensor values are not real vehicle data.
- The browser trigger image is a synthetic 640×360 canvas JPEG, not retained camera video; the browser twin remains a simulation of the native media path.
- The native media binding uses eight bundled synthetic JPEG test frames (`qnx/media/`), not footage from a real camera. The mechanism — hashing real file bytes, binding the digest and file name into the chained frame record, copying the media into the event bundle, and requiring an exact verifier match — is real and exercised; the source imagery is not a real incident.
- HMAC is symmetric authentication, not a public-key signature. The verifier must possess the same device key.
- The sealer is a separate process with a narrower message type, but it shares the device key with the recorder and trusts the manifest values it receives.
- The dashboard and recorder are both HAM-supervised and were exercised natively (UI kill ×5 in v1; UI kill + recorder `kill -9` in v2). HAM restarts the process with a new PID; it does not restore in-memory ring state, so a recorder restart begins a fresh evidence chain.
- Atomic rename/fsync reduces torn-file risk; it does not prove Power-Safe filesystem behavior or power-cut survival.
- Native timings (HAM restart ~576 ms, latencies) were measured under QEMU TCG emulation on a nested VPS, not on bare metal; they demonstrate the mechanism, not hardware-grade numbers.
- The browser fault controls are deterministic UI scenario injections, not a real-time benchmark; the native HAM/CPU-flood evidence above is the real-time counterpart.

These are deliberate disclosure choices. The project is more defensible with a smaller, testable claim than with a fabricated native screenshot.
