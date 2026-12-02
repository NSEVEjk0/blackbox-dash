# QNX 8.0 QEMU setup

This guide takes you from a clean Linux x86_64 host to a serial console running the BlackBox Dash QNX target. It assumes no existing QNX installation.

The repository can be tested on the host without QNX. A **native run** additionally requires a licensed QNX SDP 8.0 installation and a QSTI or self-built QNX image. Neither is bundled here.

## 1. Get the free QNX toolchain

1. Open <https://qnx.software/en/developers/get-started/qnx-everywhere>.
2. Create or sign in to a myQNX account.
3. Request the free non-commercial QNX Everywhere license and download **QNX SDP 8.0**.
4. Install the SDP through QNX Software Center. The examples below use `~/qnx800`, but any path works.
5. Source the environment in every shell that will build target code:

```bash
source ~/qnx800/qnxsdp-env.sh
qcc --version
mkqnximage --help >/dev/null && echo image-tools-ok
```

If `qcc` is missing, the environment file was not sourced or the install path is different. Do not continue with the target build until `qcc` resolves.

## 2. Prepare QEMU and the host tools

```bash
sudo apt-get update
sudo apt-get install -y qemu-system-x86 build-essential clang make nodejs
qemu-system-x86_64 --version
```

Use QEMU with KVM when `/dev/kvm` is writable. On a nested VPS without KVM, QEMU can still boot the image, but the demo will be slower; timing numbers from TCG must not be presented as hardware measurements.

## 3. Boot a QNX QEMU target

Use the QSTI/QNX QEMU package associated with your SDP download, following its `run-qsti.sh` or equivalent. Confirm the guest before copying anything:

```text
uname -a
pidin | head
ls /data
```

Expected: QNX 8.0.x on x86_64. `/data` must be a writable partition; the target stores its event directories under `/data/blackbox`. If your image has no `/data`, create a writable disk or change `BB_DATA_ROOT` in `qnx/src/bb_recorder.c`, `qnx/src/bb_sealer.c`, and `qnx/src/bb_dashboard.c` to a writable path. Do not use a read-only root filesystem for evidence.

## 4. Build the native processes

From the repository root:

```bash
source ~/qnx800/qnxsdp-env.sh
make -C qnx check
make -C qnx all
ls -lh build/qnx/bb_*
```

The `qnx` Makefile uses:

```text
QCC=qcc
QNX_ARCH=ntox86_64
CFLAGS=-Vgcc_$(QNX_ARCH) -O2 -g -std=c11 -Wall -Wextra
```

Override them if your SDP is installed for a different target (the target build currently exercises x86_64 QEMU):

```bash
make -C qnx QCC=/path/to/qcc QNX_ARCH=ntox86_64 all
```

The host-only `make check` also runs a stub link check for every QNX source. That catches C errors but is not a substitute for `qcc`. In particular, it cannot validate QNX header compatibility, HAM linking, or target execution.

## 5. Put the binaries inside the QNX image

### Preferred: rebuild the QEMU image

After a real `qcc` build, run:

```bash
sh qnx/image/build.sh
```

The script expects `mkqnximage` in `PATH` and QSTI/QNX image tooling that accepts the QEMU target. It installs the seven binaries plus `blackbox.start` into the image and adds a `post_start.custom` snippet that launches the target at boot. If your QSTI package uses a different directory layout, use its documented `mkqnximage` workflow and copy the same files.

### Alternative: copy into a running guest

If your QEMU/QSTI networking is configured, copy the built files to a writable guest directory, for example:

```bash
scp build/qnx/bb_* qnx/startup/blackbox.start root@<guest-ip>:/data/blackbox/bin/
```

Then run on the guest:

```bash
chmod +x /data/blackbox/bin/bb_*
sh /data/blackbox/bin/blackbox.start
```

`blackbox.start` detects `/data/blackbox/bin` when `/proc/boot` binaries are absent, adds that directory to `PATH`, and exports `BB_UI_CMD` so HAM restarts the same binary path. Inside a shell that is not using that script's environment, invoke the full path to `bb_ctl`:

```bash
/data/blackbox/bin/bb_ctl status
```

Use the QSTI package's actual login and transfer instructions. A read-only `/proc/boot` is normal; `/data` is the intended writable location.

## 6. Start and observe

The startup script starts:

```text
bb_sealer   isolated attestation process
bb_recorder SCHED_FIFO evidence owner
bb_capture  30 fps synthetic frame source
bb_dashboard UI/status process
bb_ham      HAM registrar for the dashboard
```

Check the processes and status:

```bash
pidin ar | grep -E 'bb_|ham'
/data/blackbox/bin/bb_ctl status
ls -l /data/blackbox /data/blackbox/events
```

The dashboard writes `/data/blackbox/dashboard.pid`; the HAM registrar waits for that file and attaches to the real PID.

## 7. Capture a serial log

Run QEMU from the host through `tee` so the judge can inspect the native evidence later:

```bash
mkdir -p runs
sh qnx/image/run-qemu.sh 2>&1 | tee runs/qnx-serial.log
```

In the guest, run the chaos sequence from [docs/CODELAB.md](CODELAB.md), then copy `/data/blackbox/events/<event-id>/` back to the host.

## 8. Verify a native event

The device key is created atomically at `/data/blackbox/device.key` with owner-only permissions. Copy it to the host only for verification, and do not commit it:

```bash
node tools/verify-native.mjs /path/to/event-dir --key-file /path/to/device.key
```

The verifier checks the 120-byte frame records, the frame MAC chain, the event root, the manifest MAC, and the sealer attestation. It does not prove that the original camera or sensor was honest.

## 9. Before you submit

The QNX Global Hackathon requires a repository that **shows** the project builds or runs on QNX 8.0, not merely names it. Capture and commit, under `docs/evidence/`:

- `qcc --version` and `make -C qnx all` output;
- the QNX `uname -a` output;
- `bb_ctl status` before and after an impact/traffic-stop trigger;
- one serial log showing the dashboard PID dying and a new dashboard PID after `bb_ctl killui`;
- one event directory and its native verification output (redact the device key and any personal data);
- if making a zero-drop or power-loss claim, the matching trace/log and the exact conditions. Do not infer those results from the browser twin.

That evidence is what turns the target source into a defensible QNX submission.
