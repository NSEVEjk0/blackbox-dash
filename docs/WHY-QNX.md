# Why QNX, measured

BlackBox Dash is not a dashboard that happens to run on QNX. The evidence path is a separate
process with no pointer into the UI; it is reached by typed QNX messages, scheduled at
`SCHED_FIFO` 45, and supervised by HAM. The guarantee is: the dashboard can die, the CPU can be
flooded, and the recorder keeps committing frames.

## What QNX specifically buys

| Property | Mechanism | Why it matters for evidence |
|---|---|---|
| Fault isolation | separate processes; the dashboard has no ring pointer | a UI crash cannot corrupt or stop the evidence ring |
| Typed IPC | `MsgSend` / `MsgReceive` on the hot path | frame ingress is a message, not a shared file or lock |
| Fixed priority | recorder 45, capture 30, stress at ordinary priority | recording wins under CPU contention |
| HAM supervision | `ham_attach` + `CONDDEATH` + restart | a killed UI or recorder is restarted with a new PID |
| Independent sealer | separate signer process | sealing does not share the recorder's address space |

## Measured native results (QNX 8.0, QEMU x86_64)

Source: `docs/evidence/qnx-serial-v3.log`, `docs/evidence/native-v2/`, `docs/evidence/native/`.

| Measurement | Result |
|---|---|
| Frame ingress latency, 158 samples | p50 **0.73 ms**, p95 **1.26 ms**, max **1.98 ms** |
| Worst observed tail | **226 ms** once (restart / CPU-flood window); **0 frames dropped** |
| Frames recorded | **4,297** (last sequence 4,813) |
| CPU flood | 8 threads at 100%; **0 drops** |
| HAM UI kill | x5 in v2, x2 in v3; every result `RESTARTED_NEW_PID`; recording continued |
| HAM recorder kill | new PID; capture reconnected and kept writing |
| Media binding | real JPEG bytes hashed; altered or missing media rejected |
| Bundle tampering | altered frame, media or bundle rejected by browser + Node verifiers |

The relevant real-time claim is **sustained 30 fps ingress with zero drops under CPU stress**, not
sub-millisecond actuation. BlackBox is an evidence recorder, not a motor controller; the QNX
properties that matter are isolation, priority and recovery.

## Failure-mode matrix

| Failure | Without the QNX structure | Observed on QNX |
|---|---|---|
| Dashboard crashes | preview and recorder share a process; evidence stops | UI dies; recorder keeps writing; HAM restarts the UI with a new PID |
| Recorder killed | recording stops | HAM restarts the recorder; capture reconnects; a new ring starts |
| CPU flooded | frames drop or UI starves | 8-thread flood; 0 drops; recorder at `SCHED_FIFO` 45 |
| Media altered | file silently changes | verifier re-hashes JPEG bytes; bundle rejected |
| Frame or bundle altered | chain breaks or is trusted | HMAC, chain, root and manifest checks reject |
| UI has ring access | a bug can corrupt evidence | no pointer; typed messages only |

## What this does not claim

- No power-loss durability test yet.
- No legal admissibility or safety certification.
- Synthetic capture; the browser twin is not a QNX runtime.
- Native runs are QEMU x86_64, not a production automotive ECU.
- The 226 ms tail is real; the guarantee is no dropped frames, not a hard latency bound.

## Reproduce

`make check` covers the portable core, WASM, native-format fixtures and verifier. The native QNX
logs and bundles are committed under `docs/evidence/`. See `docs/PROOF.md` for the full claim
ledger.
