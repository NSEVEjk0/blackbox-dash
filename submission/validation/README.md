# Validation artifacts

Captured from the final working tree on 2026-12-07.

| File | Meaning |
|---|---|
| `make-check.log` | Full `make check`: portable C tests, ASan/UBSan, QNX host-stub links, WASM tests, native-format fixture, sample verifier, and tamper rejection |
| `downloaded-web-sha256.txt` | Served production assets compared with the local `web/` build |

Browser-flow and production-header results are summarized in `docs/PROOF.md`; their raw logs from the December 2 snapshot were not archived. None of these files is native QNX evidence — that lives under `docs/evidence/` (v3 serial session, qcc and image build logs, and the native event bundles).
