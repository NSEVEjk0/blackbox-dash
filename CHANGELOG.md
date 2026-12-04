# Changelog

## [0.10.0] - 2026-12-04

Native v2 evidence run: real media binding and recorder HAM supervision.

### Added

- Native capture now hashes the actual bytes of media files from `/data/blackbox/media` (seeded from bundled `qnx/media/` JPEGs) and carries the media file name with each frame.
- Recorder keeps a seq → media-name map, copies referenced media into each event bundle's `media/` directory, and writes `media_<seq>=<name>:<sha256>` manifest lines.
- Native verifier gained a `mediaBinding` check: re-hashes every bundled media file and requires an exact match to both the manifest line and the frame payload digest.
- HAM now supervises the recorder as well as the dashboard (`bb_ham.c` registers both entities with `CONDDEATH` restart actions).
- Browser twin gained an optional real webcam feed (falls back to the synthetic scene when no camera is available).
- `scripts/native-test-v2.sh`: guest-side v2 test script covering media detection, HAM UI/recorder kills, CPU flood, impact/traffic-stop seals, event media listing, and evidence collection.

### Verified (native, QNX SDP 8.0 + QEMU on this host)

- All seven binaries build with real `qcc`; image rebuilds with the eight bundled JPEGs.
- Capture reports 8 media files; recorder ingests at ~30 fps with 0 drops.
- HAM UI kill: dashboard PID `389144 → 507928` (restarted).
- HAM recorder `kill -9`: recorder PID `376854 → 544790` (restarted).
- CPU flood: 0 dropped frames throughout.
- Impact event `1796367403544790` and traffic-stop event `1796367403544791` both verify with all six checks PASS, including `mediaBinding`.
- Tamper rejections: frame byte flip (frameChain/manifestMac FAIL), media JPEG byte flip (`media file frame_000.jpg hash does not match the manifest`), deleted media file (`media file frame_005.jpg is missing from the bundle`).

## [0.9.0] - 2026-12-02

Initial public hackathon release.

### Added

- Portable C evidence core with a 3,000-frame ring, per-frame HMACs, rolling SHA-256 chain, four event slots, and manifest authentication.
- QNX 8.0 target source for capture, recorder, sealer, dashboard, HAM registrar, control client, and CPU stress.
- Browser digital twin compiled from the same C core to WebAssembly.
- Guided seven-step browser proof for traffic-stop pre-roll, UI-kill replay, CPU-load replay, sealing, timeline inspection, and frame-mutation rejection.
- Bound 640×360 trigger-frame JPEG with digest, MIME, dimension, and byte-count binding inside a signed C frame.
- Incident timeline rendered from authenticated speed and G-force payloads.
- Independent Web Crypto verifier and Node bundle verifier.
- Native-format fixture and verifier with frame, manifest, label, and sealer-attestation mutation tests.
- Public codelab, QNX setup guide, architecture notes, threat model, and claim ledger.
- Responsive site with GitHub/release links, social preview card, robots file, sitemap, and strict production headers.

### Verified

- Host C tests and ASan/UBSan.
- Host-stub compilation and linking of all seven QNX translation units.
- WebAssembly build and deterministic evidence tests.
- Clean sample acceptance and tampered sample rejection in both independent verifiers.
- Local, downloaded-production, and live-production Chromium flows.
- Mobile and tablet overflow checks.

### Fixed

- Added freestanding WASM memory primitives so clean Clang 18 builds no longer fail on linker-emitted `memcpy` calls.

### Not yet verified

- Native HAM restart timing on bare metal (measured under QEMU).
- Native CPU-stress timing on bare metal (0-drop behavior observed under QEMU).
- Real camera/audio media retention (media binding uses synthetic JPEG test frames).
- Power-loss survival.

The hosted browser twin is not a substitute for the native evidence required by the hackathon rules.
