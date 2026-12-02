# Contributing

Keep the demo's tested-versus-pending distinction intact. A change that makes
the browser proof more compelling must not imply that browser timers are QNX
scheduling evidence.

## Local checks

```bash
make check
mkdir -p build/screenshots
chromium --headless=new --no-sandbox --disable-gpu \
  --remote-debugging-port=9222 --user-data-dir="$PWD/build/chrome-profile" about:blank &
python3 -m http.server 8080 --directory web &
node tests/browser_test.mjs
BASE_URL=http://127.0.0.1:8080/ make test-site
```

## Native QNX changes

A native claim requires a licensed QNX SDP 8.0 build and captured QSTI/QEMU
evidence. Use [docs/CODELAB.md](docs/CODELAB.md) and update
[docs/PROOF.md](docs/PROOF.md) only with artifacts produced by that run.

Never commit a real device key, license file, bearer token, or personal evidence
bundle.
