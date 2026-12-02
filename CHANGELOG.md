# Changelog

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

- Native QNX build with `qcc`.
- QSTI/QEMU boot and serial evidence.
- Native HAM restart timing.
- Native CPU-stress timing and zero-drop behavior.
- Native camera/audio media retention.
- Power-loss survival.

The hosted browser twin is not a substitute for the native evidence required by the hackathon rules.
