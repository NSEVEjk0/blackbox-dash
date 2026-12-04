# BlackBox Dash

## Evidence never blinks.

**Category:** Automotive & Mobility
**Bonus targets:** Best Use of QNX-specific Technologies; Best Codelab/Tutorial

### Inspiration

A crash, hit-and-run, or tense traffic stop is exactly when a phone dashcam is most likely to fail: an OS update steals the UI thread, the app crashes while finalizing a file, or power disappears in the middle of a write. The driver is left with a corrupted clip or no clip at all.

QNX is trusted in vehicles and medical devices because the system can isolate faults and schedule time-critical work deterministically. BlackBox Dash asks a simple question: what if the evidence recorder were designed more like a flight recorder than a camera app?

### What it does

BlackBox Dash keeps a 3,000-frame pre-roll ring in RAM. When an impact, panic button, or traffic-stop witness trigger fires, the recorder locks the previous 30–60 seconds and continues capturing post-roll. Each frame record commits its payload digest, sequence, timestamp, size, latency, and the previous chain value with HMAC-SHA256. The completed event is authenticated by a manifest, and a separate sealer process writes an additional attestation.

The judge-facing browser twin runs the same portable C evidence core compiled to WebAssembly. It turns the failure path into one auditable run:

- press **Run the 30-second proof** to execute traffic-stop pre-roll, UI kill, CPU-flood replay, sealing, timeline inspection, and frame-mutation rejection;
- trigger a 4.5G impact and seal 30 seconds of pre-roll;
- lock 60 seconds of traffic-stop pre-roll plus post-roll;
- kill the dashboard and watch the C engine keep advancing while a HAM recovery replay runs;
- inject a synthetic CPU-flood scenario;
- inspect the actual trigger-frame JPEG, its bound SHA-256, and a speed/G-force timeline of the incident window;
- mutate a frame digest and watch the chain reject it;
- export the bundle and challenge it in an independent Web Crypto verifier, including an attempt to alter the trigger image.

The browser is explicitly labeled a digital twin. Its fault controls are scenario injections, not a claim of native QNX scheduling. Its trigger image is a synthetic canvas JPEG, not retained camera video.

### How we built it

The native target is split into seven processes:

- `bb_capture` sends typed frame messages with `MsgSend` at `SCHED_FIFO` priority 30.
- `bb_recorder` owns the RAM ring, event state, HMAC chain, manifest, and event publication at priority 45.
- `bb_sealer` receives one typed seal message and writes a domain-separated attestation.
- `bb_dashboard` consumes status and issues commands but has no pointer into the recorder address space.
- `bb_ham` registers the dashboard with a `CONDDEATH` restart action.
- `bb_stress` burns CPU at ordinary priority with no evidence-path access.
- `bb_ctl` drives status, trigger, UI-kill, and stress commands.

Evidence is published under a partial directory, fsynced, then renamed into place. The sealer uses the same atomic pattern for `seal.txt`. The browser verifier and Node verifier independently recompute payload hashes, frame MACs, the chain root, the manifest MAC, byte accounting, and sequence gaps.

For the browser proof, the trigger path snapshots the synthetic dashcam into a 640×360 JPEG, hashes those bytes, and ingests a C anchor frame containing the digest, MIME type, dimensions, and byte count before firing the event. The exporter includes the JPEG in `visual_evidence`; both verifiers re-hash it and require an exact match to the signed frame payload. Missing, altered, unreferenced, or metadata-mismatched attachments fail closed. A separate SVG timeline renders the retained speed and G-force samples and marks the pre-roll trigger boundary.

### Why QNX is the right foundation

The important part is not that a recorder can write a file. It is that the evidence path is isolated from the UI and can be assigned a real-time priority independently of rendering, status polling, and background load. The QNX process graph gives the recorder its own address space, a typed message boundary, and a scheduler policy that does not depend on a web view staying responsive. HAM supervises both the dashboard and the recorder: a killed UI or a `kill -9` of the recorder is detected and restarted with a new PID.

The browser twin does not claim to be a QNX scheduler. Native claims are tracked in `docs/PROOF.md` and are backed by serial evidence from a QNX SDP 8.0 `qcc` build and a QEMU run on this host: all seven processes online, HAM UI-kill restarts, HAM recorder `kill -9` restart, a CPU-flood run with zero dropped frames, and two native event bundles that pass the independent verifier (tampered copies rejected, including media-file tampering).

### Differentiation

Most dashcam demos stop at recording after a trigger. BlackBox Dash combines four things in one system:

1. **Retroactive traffic-stop evidence:** the ring is already recording before the driver reaches for a phone.
2. **Payload- and visual-bound cryptographic evidence:** exported payload bytes and the trigger-frame JPEG are checked against the signed frame record, not merely described as “signed.”
3. **An independent judge path:** a separate Web Crypto page and Node CLI challenge the bundle instead of trusting the recorder UI.
4. **An inspectable incident narrative:** the sealed view reconstructs the pre-roll boundary and speed/G-force traces from the authenticated payloads instead of showing a generic “success” badge.
5. **An interactive honesty test:** a guided failure run and live kill/load/mutation panel, paired with a visible tested-versus-pending ledger and a native-format sealer attestation.

The codelab makes the QNX-specific design reproducible for another builder rather than hiding it behind a demo video.

### Challenges

- Keeping the cryptographic canonical encoding identical across C, WebAssembly, Web Crypto, and Node.
- Making a browser twin that is compelling without implying it proves QNX timing.
- Preserving a coherent pre-roll boundary while events seal and sequence gaps occur.
- Designing an atomic publish path and a verifier that fails closed on malformed or mutated input.
- Presenting an ambitious automotive idea with a smaller, defensible claim set.

### Accomplishments

- Working portable core with known-answer crypto tests, ASan/UBSan, ring/event tests, and mutation rejection.
- Working browser twin tested through headless Chromium.
- Independent browser and Node verification of the same exported bundle.
- Guided proof with incident timeline and a trigger-frame JPEG whose digest is bound into a signed C frame; both verifiers reject altered, missing, unreferenced, and metadata-mismatched images.
- Native-format fixture verifier that rejects frame, manifest, and attestation mutations.
- Complete QNX process source, startup graph, image helper, setup guide, codelab, architecture notes, and proof ledger.

### What we learned

The most credible demo is not the one with the largest unverified number. It is the one where a judge can inspect the trust boundary, change a byte, and watch the system refuse to pretend. QNX makes the isolation story concrete; cryptography makes the evidence story concrete; the browser twin makes both testable without hardware.

### What’s next

- HAM-supervise capture with a power-safe persisted ring (dashboard and recorder are already supervised).
- Integrate a real camera/audio pipeline and bind media segment digests into the same chain (the current media binding uses synthetic JPEG test frames).
- Provision a protected per-device key or asymmetric signing key.
- Add trusted time, key identity, retention policy, and legal/privacy controls.
- Run long-duration stress and power-cut tests on target hardware.

### Built with

QNX 8.0 target APIs, C11, QNX native message passing, HAM, `SCHED_FIFO`, WebAssembly, JavaScript, Web Crypto, Node.js, QSTI/QEMU setup, SHA-256, HMAC-SHA256, HTML, CSS.

### Try it

- Chaos lab: `https://blackbox-dash.vercel.app`
- Verifier: `https://blackbox-dash.vercel.app/verifier.html`
- Source: `https://github.com/NSEVEjk0/blackbox-dash`
- Codelab: `https://github.com/NSEVEjk0/blackbox-dash/blob/main/docs/CODELAB.md`
- Downloads: `https://github.com/NSEVEjk0/blackbox-dash/releases/latest`

**Truthful status:** the hosted demo is a browser digital twin using the same portable C core. Its visual and timeline evidence are browser features. The native QNX build, HAM recovery (UI + recorder), zero-drop CPU-stress run, and real media binding are proven on this host under QNX SDP 8.0 + QEMU with serial evidence in `docs/PROOF.md`; the native media files are synthetic JPEG test frames, not camera footage. Power-loss survival and hardware-grade timing are not claimed.
