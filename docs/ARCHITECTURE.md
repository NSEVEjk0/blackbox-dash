# Architecture

BlackBox Dash is designed around one boundary: **the dashboard is not on the evidence path**.

The QNX target keeps the ring, HMAC chain, event state, and sealed manifest in the recorder process. The dashboard can request status and trigger an event through typed messages, but it has no pointer into the recorder address space. A dashboard crash therefore cannot corrupt the ring by construction in this design.

The hosted browser application is a **digital twin**, not a QNX runtime. It compiles the same portable C evidence core to WebAssembly and replaces QNX messages and HAM with deterministic UI scenario replays. The browser also binds a trigger-frame JPEG and an incident timeline into its exported demonstration, but those are twin features, not implemented native camera capture. The hosted page never claims to measure QNX scheduling.

## Deployment shapes

| Surface | Purpose | Runtime status |
|---|---|---|
| Browser twin | Judge-accessible evidence and fault demo | Tested here |
| Portable C core | Ring, SHA-256, HMAC chain, events, verification | Tested here, including ASan/UBSan |
| Native QNX target | Process-isolated recorder with HAM-managed dashboard | Source and host-stub link checks only; native run pending |
| Native verifier | Offline validation of `frames.bin`, `manifest.txt`, `seal.txt` | Tested against a host-generated native-format fixture |

## Process graph

```text
                     QNX 8.0 target

  bb_capture  -- BB_MSG_FRAME -->  bb_recorder  -- BB_MSG_SEAL -->  bb_sealer
  SCHED_FIFO 30                   SCHED_FIFO 45                  HMAC attestation
  30 fps synthetic source         ring + event state             seal.txt
                                       ^
                                       |
                          BB_MSG_STATUS / BB_MSG_COMMAND
                                       |
                                  bb_dashboard  <-- CONDDEATH restart --  bb_ham

  bb_stress: ordinary-priority CPU workers. No channel or pointer to the recorder.
  bb_ctl:    control client for status, triggers, UI kill, and stress launch.
```

### Process responsibilities

| Process | Scheduling | Boundary | Current failure behavior |
|---|---|---|---|
| `bb_capture` | `SCHED_FIFO` priority 30 | Sends fixed frame messages to the recorder channel | If capture dies, new frames stop. Capture is not HAM-supervised in this version. |
| `bb_recorder` | `SCHED_FIFO` priority 45 | Owns `bb_context`, ring, event slots, manifest generation, and event publication | HAM `CONDDEATH` restarts the recorder with a new PID (proven natively with `kill -9`); the restarted recorder begins a fresh in-memory ring. |
| `bb_sealer` | Default scheduling | Receives one typed seal message, derives an attestation MAC, atomically writes `seal.txt` | If absent, the recorder retries after later frames. The sealed manifest remains valid but an unattested bundle is incomplete from the native verifier's perspective. |
| `bb_dashboard` | Default scheduling | Status/command client only; writes its PID file | HAM `CONDDEATH` is intended to restart it. Native recovery is pending runtime proof. |
| `bb_ham` | Default scheduling | Registers the dashboard entity, death condition, and restart action | The registrar exits after registration; HAM owns the policy. |
| `bb_stress` | Default scheduling | Synthetic CPU burners | Cannot access the recorder ring or its channel. |

The dashboard and stress tool are intentionally outside the evidence path. The recorder owns the evidence state; no distributed lock or shared file is involved in frame ingest.

## Ring and event model

The portable core reserves `BB_RING_CAPACITY = 3000` frame records. At the synthetic 30 fps rate that is 100 seconds of RAM history. A record contains sequence, monotonic timestamp, byte count, latency, payload digest, previous chain value, and frame MAC.

An event slot holds up to 3,000 frame records. Four event slots rotate in memory. An event captures a requested prefix from the ring at trigger time, then appends subsequent frames for the requested post-roll. When the post-roll is complete, the core sets the event state to sealed, computes the manifest MAC, and clears the active event.

| Trigger | Browser twin | Native `bb_ctl` command | Pre-roll | Post-roll |
|---|---|---:|---:|---:|
| Impact | 4.5G impact | `bb_ctl crash` | 900 frames / 30s | 90 frames / 3s |
| Traffic stop | Traffic-stop witness | `bb_ctl stop` | 1,800 frames / 60s | 150 frames / 5s |
| Panic | Panic witness | `bb_ctl panic` | 1,800 frames / 60s | 90 frames / 3s |
| Manual seal | Integrity baseline | `bb_ctl seal` | 1,800 frames / 60s | 0 |

The core counts sequence gaps when a later frame arrives with `seq > last_seq + 1`. The event header reports the difference between its sequence span and its retained frame count. A gap is preserved as evidence rather than hidden.

## Integrity path

For the full byte layout and domain strings, see [evidence-format.md](evidence-format.md).

1. **Payload digest.** The capture source, or the browser bridge, computes SHA-256 over the captured payload. The QNX capture source hashes the actual bytes of media files from `/data/blackbox/media` (seeded from the bundled `qnx/media/` JPEGs) and carries the file name with each frame; if no media is present it falls back to a deterministic synthetic digest. The browser twin retains the synthetic JSON payload itself and exports it with the bundle.
2. **Frame MAC.** The core hashes a domain string, previous chain value, sequence, timestamp, size, latency, and payload digest, then applies HMAC-SHA256 with the device key. Every field that describes the frame is committed.
3. **Rolling chain.** The next chain value is `SHA-256(previous_chain || frame_mac)`. Reordering, deleting, or changing a frame breaks the link or final root.
4. **Manifest MAC.** At seal completion, the core authenticates the event ID, trigger and seal timestamps, sequence window, byte total, type, counts, post-roll target, label, root, and initial chain.
5. **Sealer attestation.** The sealer receives the event window, counts, root, and manifest MAC in one typed message. It writes a domain-separated `BBD1/QNX/SEAL/v2` MAC to `seal.txt`. This is an attestation from a separate process, not an independent key or a signature from a hardware root of trust.
6. **Atomic publication.** The recorder writes `frames.bin` and `manifest.txt` under a partial directory, fsyncs the files and directory, then renames the directory into place. The sealer writes its seal file to a temporary path and renames it over `seal.txt`.

The browser verifier does not call the recorder's verification function. It rebuilds the MACs and hashes with Web Crypto. The Node verifier is a third implementation. Both are compared on the same generated bundle in tests.

### Browser trigger-frame and timeline

The browser twin's trigger path is deliberately ordered:

```text
dashcam canvas
   │  draw + JPEG encode
   ▼
640×360 JPEG bytes ──SHA-256──► visual_sha256
                                      │
                                      ▼
                         anchor JSON payload frame
                         (digest, MIME, dimensions, bytes)
                                      │
                                      ▼
                               C ring + frame MAC
                                      │
                                      ▼
                              event trigger + post-roll
                                      │
                                      ▼
                  visual_evidence[] + frames[] in export
```

The anchor frame is ingested before `bb_trigger`, so the event captures it as part of the pre-roll. The exporter refuses to produce an incomplete bundle if the referenced visual is no longer resident. On import, both verifiers decode and re-hash the attachment, require a matching signed anchor payload, and reject missing, duplicate, unreferenced, or metadata-mismatched attachments. The image bytes are not separately signed; the digest is authenticated because it is embedded in the JSON payload that the frame MAC covers.

The evidence dialog also renders an SVG speed and G-force trace from the retained telemetry payloads. The trigger divider is placed at the event's configured pre-roll boundary, and the graph is derived from the same exported frames rather than from a separate logging channel. It is a presentation of authenticated frame payloads, not a live QNX oscilloscope trace.

## QNX-specific mechanisms

### Native message passing

`qnx/src/bb_recorder.c` creates a global named channel with `name_attach`. `bb_capture.c` connects with `name_open` and submits a fixed `bb_frame_msg` with `MsgSend`. The recorder receives with `MsgReceive`, ingests the digest and metadata, and replies with `MsgReply`. The dashboard and control client use `BB_MSG_COMMAND`; the sealer uses `BB_MSG_SEAL`.

This is not socket emulation and not a browser worker boundary. The message types and request/reply path are native QNX IPC.

### Real-time scheduling

`bb_recorder` requests `SCHED_FIFO` priority 45 and `bb_capture` requests priority 30 through `sched_setscheduler`. `bb_stress` runs ordinary-priority threads and has no relationship to the recorder except competing for CPUs. The design intent is priority separation, not an unmeasured latency claim.

### HAM

`qnx/src/bb_ham.c` waits for the dashboard PID file, calls `ham_connect`, `ham_attach`, `ham_condition(CONDDEATH)`, and `ham_action_restart`. `qnx/startup/blackbox.start` starts the HAM daemon if needed and starts the registrar after the dashboard has published its PID.

Both the dashboard and the recorder are HAM-supervised. `bb_ham.c` registers two entities (`blackbox-ui` and `blackbox-recorder`) with `CONDDEATH` restart actions. A recorder restart begins a fresh in-memory ring; HAM restores the process, not the pre-crash chain. That distinction is intentional and prevents a larger claim than the code supports.

### Atomic publish and Power-Safe filesystem

The event directory rename and seal-file rename reduce torn-file exposure. QNX's Power-Safe filesystem is a deployment choice for the `/data` partition, not something exercised by the host tests. Power-loss durability remains a target-hardware verification item.

## Why the dashboard cannot corrupt the ring

The dashboard has no symbol or mapping for `g_bb` in its own process. Its only path to the recorder is `MsgSend` with a command message. The recorder validates the command type and applies trigger/state transitions inside the recorder. A compromised dashboard could request an event or ask for status, but it cannot write an arbitrary frame or root through the current message schema.

This does not protect against a compromised recorder, a compromised kernel, a debugger, or a malicious device key. Those are outside the current threat model.

## Failure behavior

| Fault | Evidence path | UI path | Verification impact |
|---|---|---|---|
| Dashboard exits or is killed | Recorder continues; capture messages continue | Expected HAM restart | No frame-chain impact in design; native PID/status evidence pending |
| Synthetic CPU flood | Recorder and capture retain priority assignments | UI may become slow | Host tests cannot establish QNX timing; no zero-drop claim is made |
| One payload digest or record byte changed | Frame MAC or chain link fails | Evidence dialog marks rejection | Independent verifier rejects |
| Trigger JPEG or attachment metadata changed | Frame payload still authenticates, but image binding fails | Evidence dialog keeps the signed anchor visible | Independent verifier rejects missing, altered, unreferenced, or mismatched visual evidence |
| Event metadata changed | Manifest MAC fails | Bundle rejected | Independent verifier rejects |
| Seal attestation changed | Attestation MAC fails | Native verifier reports failure | Native verifier rejects |
| Sealer offline at seal time | Recorder retries notification | Status still available | Unattested native bundle is incomplete; no false successful seal |
| Recorder exits | Chain stops until HAM restarts it | Dashboard reports unavailable | HAM `CONDDEATH` restart proven natively (`kill -9` → new PID); restarted recorder begins a fresh ring |
| Power loss during publish | Partial directory remains | New process sees only complete directories in the normal path | Durability not yet measured on QNX |
| Browser tab reloads | In-memory twin state is lost | Starts a fresh ring | Export the bundle first; this is not persistent storage |

## Threat model and security limits

**Covered by the current prototype**

- Offline mutation of an exported payload, frame record, event metadata, root, or sealer attestation.
- Mutation, removal, or unreferenced insertion of a browser visual attachment.
- Reordering, deleting, or substituting frames without the device key.
- A dashboard fault that does not also kill the recorder.
- Torn event publication within the limits of the local filesystem semantics.

**Not covered**

- An attacker who can read the device key or control the recorder process.
- A dishonest capture source that hashes fabricated sensor data.
- Secure time, legal chain of custody, or identity of the vehicle owner.
- Replay of a valid bundle as if it described a different incident; the event ID and metadata are authenticated, but there is no external registry or timestamp authority.
- Native QNX scheduling, HAM timing, or power-loss survival until an actual QSTI/QEMU run is captured.

The browser ships a public demo key so the verification flow can be reproduced. That key provides no security against a motivated forger. A production device must provision a unique, protected key and keep it out of the web bundle and repository.

## Current media boundary

The browser twin's payload is synthetic JSON plus one synthetic 640×360 trigger JPEG per event. It does not retain a browser video stream. The native capture process hashes the actual bytes of media files from `/data/blackbox/media` (seeded from the bundled `qnx/media/` JPEGs), carries the file name with each frame, and the recorder copies each referenced file into the event bundle's `media/` directory and writes `media_<seq>=<name>:<sha256>` manifest lines. The native verifier re-hashes the bundled files and requires an exact match to both the manifest line and the frame digest. The source imagery is synthetic test frames, not a real camera stream — a production version needs a camera/audio pipeline that writes encrypted media segments and binds each segment digest into the same chain. This remains a real implementation task, not something the synthetic frames should be used to imply has been completed.

## Production hardening

1. Put capture and recorder under a carefully tested multi-process recovery policy without losing the ring; merely restarting the recorder would not preserve its in-memory chain.
2. Persist a double-buffered ring or a power-safe append log so a recorder restart can resume the chain.
3. Store real encrypted media segments and bind each segment's digest and encryption metadata into every frame record.
4. Provision a per-device key in a secure element or TPM-backed store and publish a key identifier with the manifest.
5. Use trusted time or a signed monotonic counter, and document the clock trust boundary.
6. Run long-duration QNX stress, kill, fault-injection, and power-cut tests under KVM and hardware.
7. Replace the HMAC-only design or clearly define the verifier's key-custody model; a symmetric HMAC is not a public-key signature.
8. Add legal and privacy controls for recording, retention, consent, and evidence export.

## Related documents

- [QNX setup](QNX_SETUP.md)
- [Codelab](CODELAB.md)
- [Evidence format](evidence-format.md)
- [Proof ledger](PROOF.md)
