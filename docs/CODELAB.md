# Codelab: build a self-healing QNX evidence recorder

This codelab teaches the QNX-specific parts of BlackBox Dash. You will boot a QNX 8.0 guest, start isolated processes, send typed messages over a named channel, kill the dashboard, watch HAM restart it, and verify that the evidence chain is still intact.

Estimated time after the SDP is installed: 30–45 minutes.

Prerequisites: [QNX_SETUP.md](QNX_SETUP.md), a writable `/data` partition, and the repository checkout on the host.

```bash
git clone https://github.com/NSEVEjk0/blackbox-dash.git
cd blackbox-dash
```

If the binaries are in `/data/blackbox/bin` rather than `/proc/boot`, run `export PATH=/data/blackbox/bin:$PATH` in the guest shell before using the short `bb_ctl` commands below.

## What you are building

```text
bb_capture  ── BB_MSG_FRAME ──►  bb_recorder  ── BB_MSG_SEAL ──►  bb_sealer
 priority 30                      priority 45                      typed attestation
 30 fps                           ring + event state               seal.txt
                                     ▲
                                     │ status / trigger commands
                                  bb_dashboard  ◄── HAM CONDDEATH restart

bb_stress: unrelated CPU load; no channel to the ring
```

The important boundary is not the camera. It is the fact that the **dashboard cannot reach the recorder's address space**. It can send a message and receive a status reply. It cannot point at the ring.

## Checkpoint 1 — the portable core without QNX

On the host:

```bash
make test
make test-sanitize
make qnx-check
```

Expected:

```text
core tests: ok
qnx stub link check: bb_recorder
...
qnx stub link check: bb_stress
```

This proves the ring, sequence accounting, HMAC chain, manifest, and mutation rejection on the host. It does **not** prove QNX scheduling.

## Checkpoint 2 — compile the real target

```bash
source ~/qnx800/qnxsdp-env.sh
make -C qnx check
make -C qnx all
```

Confirm the binaries are QNX executables, not host ELF files:

```bash
file build/qnx/bb_recorder
readelf -h build/qnx/bb_recorder | head
```

If the build fails, fix the toolchain first. A stub-link check on the host is not a substitute.

## Checkpoint 3 — start the process graph

Copy the binaries into the guest using [QNX_SETUP.md](QNX_SETUP.md), then:

```bash
sh /proc/boot/blackbox.start &
pidin ar | grep -E 'bb_|ham'
bb_ctl status
```

You should see a growing `last_seq` and a non-zero ring count. Record the actual `drops` value; do not force a zero-drop claim. The frame source is synthetic in QEMU, and the exact frame count is not a timing result.

## Checkpoint 4 — kill the UI, not the recorder

```bash
bb_ctl killui
pidin ar | grep bb_dashboard
bb_ctl status
```

Expected sequence:

1. `slay` kills the dashboard.
2. HAM receives `CONDDEATH`.
3. HAM launches the registered dashboard path again (the startup script selects `/proc/boot/bb_dashboard` or `/data/blackbox/bin/bb_dashboard`).
4. The recorder's `last_seq` keeps increasing.

The PID is evidence. Save the `pidin` output before and after the kill. The dashboard rewrites `/data/blackbox/dashboard.pid` on restart.

**What this does not prove:** the recorder is HAM-supervised in the current version (the v2 run shows a `kill -9` of the recorder restarted with a new PID), but a recorder restart begins a fresh in-memory ring; HAM restores the process, not the pre-crash chain. Capture itself is not yet HAM-supervised.

## Checkpoint 5 — flood the CPU

```bash
bb_ctl stress
sleep 2
bb_ctl status
sleep 10
bb_ctl status
```

`bb_stress` creates burner threads at ordinary scheduling priority. Capture is `SCHED_FIFO` 30 and the recorder is 45. The intended lesson is priority separation. Capture the two status lines and the corresponding serial log. Do not report a zero-drop result unless those artifacts show it; a browser twin is not a substitute.

## Checkpoint 6 — seal an impact or traffic stop

```bash
bb_ctl crash
bb_ctl status
sleep 5
bb_ctl status
```

The impact preset seals 30 seconds of pre-roll plus 3 seconds of post-roll. The recorder refuses a second trigger while the first event is still sealing (`EBUSY`), so wait for the event to finish before starting another one.

To produce a separate traffic-stop event:

```bash
bb_ctl stop
sleep 7
bb_ctl status
ls -l /data/blackbox/events/
```

The traffic-stop preset seals 60 seconds of pre-roll plus 5 seconds of post-roll.

An event directory contains:

```text
frames.bin     fixed 120-byte frame records
manifest.txt   authenticated event metadata and chain root
seal.txt       sealer attestation over the event window
```

Open `manifest.txt` and note `frame_count`, `dropped_frames`, `initial_chain`, `chain_root`, and `manifest_mac`. The names correspond directly to the browser verifier checks.

## Checkpoint 7 — tamper with a copy

Copy one event directory and flip one byte in `frames.bin`. Do not modify the original.

```bash
mkdir -p /data/blackbox/events/tamper-copy
cp /data/blackbox/events/<event-id>/* /data/blackbox/events/tamper-copy/
# edit one byte with your preferred binary-safe tool, or use a host-side copy
```

Then, on the host:

```bash
node tools/verify-native.mjs /path/to/tamper-copy --key-file device.key
```

Expected: `NATIVE BUNDLE REJECTED`, with a failing frame-chain or manifest check. The original directory must still verify.

## Checkpoint 8 — preserve the native proof

Save the serial console from the QNX terminal and copy these artifacts to the host under a new evidence directory:

```bash
pidin ar | grep -E 'bb_|ham'
bb_ctl status
ls -l /data/blackbox/events/
```

Include `uname -a`, the build command output, the pre-kill and post-restart dashboard PIDs, and the status output showing the recorder sequence advancing across the UI kill. Run `tools/verify-native.mjs` on the copied event directory and keep its successful output next to the event files. Never copy `device.key` into a public repository.

## Checkpoint 9 — explain the chain

For each frame record, the recorder computes:

```text
frame_digest = SHA-256(domain || previous_chain || header || payload_digest)
frame_mac    = HMAC(device_key, SHA-256(...))
next_chain   = SHA-256(previous_chain || frame_mac)
```

At seal time, the recorder computes an HMAC over the event metadata and root into `manifest_mac`. The sealer receives a typed message containing the window, counts, root, and manifest MAC, then emits `attestation_mac` over those values. HMAC is symmetric authentication, not a public-key signature.

Why split it this way?

- A changed payload changes the payload digest.
- A changed sequence, timestamp, size, or latency changes the frame MAC input.
- A changed frame breaks the `chain_before` link and the final root.
- A changed label, count, root, or timestamp breaks the manifest MAC.
- A changed manifest MAC breaks the sealer attestation.

## Checkpoint 10 — the browser twin

On a host with Node 22+:

```bash
make wasm
python3 -m http.server 8080 --directory web
```

Open <http://127.0.0.1:8080>. The page loads `engine.wasm`, primes 1,800 frames, and exposes the same C engine through a small JavaScript bridge. Click **Run the 30-second proof** to execute the guided flow: traffic-stop trigger, dashboard-kill replay, CPU-load replay, sealing, timeline inspection, and frame-mutation rejection.

Open the sealed event and inspect the 640×360 trigger-frame JPEG. Its bytes were hashed before the event trigger, and that digest plus MIME type, dimensions, and byte count were ingested into a C anchor frame. Download the bundle and load it into `verifier.html`; the six checks include re-hashing the JPEG and matching it to the signed anchor payload. The verifier rejects changed image bytes and changed image metadata. This demonstrates export integrity, not that a browser canvas is a trusted camera.

The UI's sabotage controls are simulations of injected faults, not QNX evidence. The native target binds real media files (synthetic JPEG test frames) into event bundles via `media_` manifest lines; the native verifier's `mediaBinding` check re-hashes them. Use the browser to demonstrate the shared evidence logic and interactive verifier; use the QNX serial log (`docs/evidence/qnx-serial-v2.log`) for the native claim.

## Submission checklist

- [x] `make check` passes on a clean host.
- [x] `make -C qnx all` passes with a real `qcc` (QNX SDP 8.0, gcc_ntox86_64 12.2.0).
- [x] QNX `uname -a` and `pidin` logs are saved (see `docs/evidence/qnx-serial-native.log`).
- [x] Dashboard PID changes after HAM restart (5 restarts observed, `380952 → 507928 → 602136 → 786456 → 897048 → 974872`; v2: `389144 → 507928`).
- [x] Recorder PID changes after HAM restart (v2: `kill -9` → `376854 → 544790`).
- [x] `bb_ctl status` shows the ring advancing across the UI kill (sequence continued, 0 drops).
- [x] At least one native event verifies with `tools/verify-native.mjs` (v1: two events, five checks PASS; v2: two events, six checks PASS including `mediaBinding`).
- [x] A copied tampered event is rejected (frame MAC mismatch at frame #43; v2 tamper tests: frame byte flip, media JPEG byte flip, and deleted media file all rejected).
- [ ] The demo video shows QNX, not only the browser twin (serial log exists; video capture is the remaining step).
- [x] Claims that were not measured are labeled as pending.
