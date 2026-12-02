# Validation logs

These logs were captured on the 2026-12-02 release snapshot.

| File | Meaning |
|---|---|
| `make-check.log` | Portable C tests, ASan/UBSan, QNX host-stub links, WASM, native-format fixture, sample verifier |
| `independent-verifier-samples.log` | Clean sample accepted; tampered sample rejected with exit code 1 |
| `local-site-check.log` | Local static app, social assets, sitemap, WASM, and sample checks |
| `local-browser-test.log` | Full local Chromium flow |
| `production-site-check.log` | Strict hosted headers, MIME, social assets, sitemap, and verifier samples |
| `production-browser-test.log` | Full Chromium flow against the public Vercel alias |
| `downloaded-web-site-check.log` | Static check of the downloaded production app |
| `downloaded-web-browser-test.log` | Full Chromium flow against the downloaded app |
| `downloaded-web-sha256.txt` | Served production assets compared with the local `web/` build |

The production and downloaded-app runs are separate from the local run. None of
these logs is native QNX evidence.
