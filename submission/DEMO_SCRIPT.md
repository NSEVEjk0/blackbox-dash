# Demo video script (2:50 maximum)

The official rules require footage of the project functioning on the platform it targets. A browser-only video is not sufficient for a QNX submission. Record the native QSTI/QEMU sequence below as well as the hosted twin, or do not represent the entry as natively verified.

Use no copyrighted music, third-party footage, or unlicensed trademarks. Keep the public demo key visible and keep the digital-twin disclosure audible.

## 0:00–0:12 — Cold open

**Screen:** Browser twin, wide desktop view, 60-second ring primed. Do not start with a logo animation.

**Voiceover:** “At the moment of a crash or a traffic stop, a normal dashcam is most likely to fail. Background load freezes the UI. The app dies. The file is half-written. BlackBox Dash makes the evidence path independent of every one of those failures.”

**On-screen text:** `BROWSER DIGITAL TWIN · SAME C EVIDENCE CORE`

## 0:12–0:35 — Traffic-stop pre-roll

**Action:** Click **Traffic-stop witness**. Let the post-roll seal. Open the sealed event and show the trigger frame, signed image digest, pre-roll divider, and telemetry timeline.

**Voiceover:** “A traffic stop is not only a collision problem. The driver needs what happened before they reached for a phone. The C ring already holds 60 seconds. One trigger locks that past into an authenticated window, keeps recording post-roll, and binds the actual trigger-frame JPEG into the chain. The timeline reconstructs speed and G-force from the same authenticated payloads.”

**Screen:** Highlight the trigger JPEG digest, the 60-second pre-roll divider, `frame_count`, `dropped_frames`, `root`, and `manifest_mac`.

## 0:35–1:00 — Kill the dashboard

**Action:** Start a second event or use the intact ring, then click **Kill UI process**. Hold on the overlay while the sequence counter advances. Let the HAM recovery replay finish and show the new dashboard PID.

**Voiceover:** “This is the scenario that breaks camera apps. The dashboard is killed. In the native design, the dashboard is a separate process with no pointer into the recorder ring. The recorder continues to receive frames. HAM owns the `CONDDEATH` restart action. The hosted page is replaying the fault, not measuring QNX; the native PID evidence appears later in this video.”

**On-screen text:** `SIMULATED FAILURE IN THIS BROWSER TWIN`

## 1:00–1:18 — CPU-flood scenario

**Action:** Click **Flood CPU 100%**. Keep the recorder and frame counter visible. Wait for completion.

**Voiceover:** “The target gives the recorder `SCHED_FIFO` priority 45 and capture priority 30. The stress tool runs ordinary-priority threads and cannot reach the ring. The browser button is an emulated load scenario. The native status log, not this animation, is what establishes the real-time result.”

## 1:18–1:48 — Tamper test and independent verifier

**Action:** Click **Attempt evidence edit**, show the broken chain window, then download the bundle. Open the verifier, load the clean sample, then the tampered sample.

**Voiceover:** “Now change one payload byte. The payload hash no longer matches its committed digest. The frame MAC and chain root can no longer be reproduced. This verifier does not reuse the recorder's verification call; it recomputes the canonical encoding with Web Crypto. A clean bundle passes all six checks. The tampered bundle is rejected at the payload check.”

**Screen:** Show `PASS` and `FAIL` check cards. Keep the independent-verifier URL visible.

## 1:48–2:10 — QNX source and build evidence

**Required footage:** QNX 8.0 QEMU serial terminal, not the hosted page.

Show, in order:

1. `uname -a` showing QNX 8.0.x.
2. `make -C qnx all` output from a real `qcc` toolchain.
3. `pidin ar` with the seven `bb_` processes and `ham`.
4. `bb_ctl status` with the ring `last_seq` advancing.
5. `bb_ctl killui`; show the old dashboard PID dying and a new PID appearing after HAM restart, then `bb_ctl status` showing the recorder still advancing.

**Voiceover:** “Here is the native run. The recorder owns the channel and the ring. The dashboard dies; HAM restarts the registered dashboard path; the recorder sequence continues. This is the evidence that separates the QNX target from the browser twin.”

If this footage does not exist yet, stop here and record the video after the native run. Do not substitute an animation, a host stub, or a screenshot of source code.

## 2:10–2:28 — Native bundle verification

**Required footage:** Copy the QNX event directory to the host. Run:

```bash
node tools/verify-native.mjs /path/to/event --key-file /path/to/device.key
```

Show `NATIVE BUNDLE VERIFIED`. Then flip one byte in a copied `frames.bin` and show `NATIVE BUNDLE REJECTED`. Do not display the key bytes.

**Voiceover:** “The native bundle is verified outside QNX. The sealer attestation is checked too. Change a frame byte and the verifier fails closed. The key stays on the device; the verifier receives it locally.”

## 2:28–2:50 — Close

**Screen:** Architecture split: QNX process graph on one side, browser verifier on the other. Show repository and codelab URLs.

**Voiceover:** “BlackBox Dash is not another camera app. It is a flight recorder for the moments when a driver needs proof: isolated QNX processes, retroactive evidence, a cryptographic chain over the payload, an independent verifier, and a codelab another builder can reproduce. Evidence should survive the failure. Evidence never blinks.”

**On-screen text:** `github.com/NSEVEjk0/blackbox-dash · blackbox-dash.vercel.app`
Use `NATIVE EVIDENCE: PENDING` until the QSTI sequence has actually been recorded.

## Production checklist

- Total runtime under 3:00.
- Browser twin labeled on screen and in narration.
- Public demo key disclosed; no real device key shown.
- Native QNX footage present and unedited enough to show the sequence.
- No copyrighted music or third-party clips.
- Repository, codelab, verifier, and hosted demo URLs checked immediately before upload.
- GitHub source and release links checked: `https://github.com/NSEVEjk0/blackbox-dash` and `https://github.com/NSEVEjk0/blackbox-dash/releases/latest`.
- YouTube visibility set to public, not unlisted.
