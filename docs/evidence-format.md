# Evidence format

This document is the canonical byte-level description of the BlackBox Dash evidence format. It covers both the browser-twin JSON export and the native QNX bundle.

All integer fields used in a cryptographic input are encoded **little-endian**. Hex values are lowercase in generated files; verifiers accept either case. `SHA-256` and `HMAC-SHA256` are standard implementations with 32-byte outputs.

## What is authenticated

The format authenticates the frame payload digest, frame metadata, chain order, event metadata, the sealer's attestation, and any browser trigger-frame attachment that is bound into a signed frame payload. It does not authenticate the authenticity of the camera or sensor source, the accuracy of a clock, or a legal chain of custody.

The browser demo uses this public 32-byte ASCII key:

```text
BBD1/QNX/EVIDENCE/2026-12-02/DEM
```

That key is intentionally public so a judge can reproduce the flow. It provides no security against an attacker who can read this repository. Production must provision a unique device key and keep it out of the browser and source tree.

## Domain separation

| Purpose | ASCII domain string | Length |
|---|---|---:|
| Frame authentication | `BBD1/FRAME/v1` | 13 bytes |
| Event manifest authentication | `BBD1/MANIFEST/v1` | 16 bytes |
| Native sealer attestation | `BBD1/QNX/SEAL/v2` | 16 bytes |

There is no separator byte between a domain string and the following binary field. The fixed domain length defines the boundary.

## 1. Payload digest

The payload digest is:

```text
payload_sha256 = SHA-256(payload_bytes)
```

In the browser twin, `payload_bytes` is the UTF-8 encoding of the exported `payload` string. The exported `size_bytes` must equal the number of UTF-8 bytes, not the number of JavaScript UTF-16 code units.

The current QNX capture process generates a deterministic synthetic byte sequence and hashes it. The native bundle stores the digest but not the original media bytes. A production camera/audio pipeline must supply real payload bytes and retain the corresponding media artifact.

## 2. Frame record

`frames.bin` is a sequence of fixed 120-byte records. At 30 fps, a 3,000-frame event is 360,000 bytes before any media artifact.

| Offset | Size | Field | Encoding |
|---:|---:|---|---|
| 0 | 8 | `seq` | unsigned 64-bit little-endian |
| 8 | 8 | `ts_ns` | unsigned 64-bit little-endian |
| 16 | 4 | `size_bytes` | unsigned 32-bit little-endian |
| 20 | 4 | `latency_us` | unsigned 32-bit little-endian |
| 24 | 32 | `sha256` / payload digest | raw bytes |
| 56 | 32 | `chain_before` | raw bytes |
| 88 | 32 | `frame_mac` | raw bytes |

The header used in the MAC is exactly the first 24 bytes of this record, without the digest or chain fields.

### Frame MAC

```text
header = seq_le64 || ts_ns_le64 || size_bytes_le32 || latency_us_le32

material = "BBD1/FRAME/v1" ||
           chain_before ||
           header ||
           payload_sha256

frame_mac = HMAC-SHA256(
    device_key,
    SHA-256(material)
)
```

The outer hash gives the MAC a fixed-size input and makes the entire structured record part of the HMAC input. `chain_before` is the chain value immediately before this frame.

### Rolling chain

```text
initial_chain = chain value before the first retained frame

next_chain = SHA-256(chain_before || frame_mac)
```

The chain has no additional domain string. The last `next_chain` value in an event is its `chain_root`.

## 3. Manifest

The manifest MAC input has a fixed 64-byte header, followed by a fixed 32-byte label field, the root, and the initial chain.

| Header offset | Size | Field | Encoding |
|---:|---:|---|---|
| 0 | 8 | `event_id` | unsigned 64-bit little-endian |
| 8 | 8 | `trigger_ts_ns` | unsigned 64-bit little-endian |
| 16 | 8 | `first_seq` | unsigned 64-bit little-endian |
| 24 | 8 | `last_seq` | unsigned 64-bit little-endian |
| 32 | 8 | `bytes` | unsigned 64-bit little-endian |
| 40 | 8 | `sealed_ts_ns` | unsigned 64-bit little-endian |
| 48 | 4 | `type` | unsigned 32-bit little-endian |
| 52 | 4 | `frame_count` | unsigned 32-bit little-endian |
| 56 | 4 | `post_target` | unsigned 32-bit little-endian |
| 60 | 4 | `dropped_frames` | unsigned 32-bit little-endian |

The event types are:

| Value | Name |
|---:|---|
| 0 | manual |
| 1 | impact |
| 2 | panic |
| 3 | traffic stop |

The label is a UTF-8 byte string of **at most 31 bytes**, followed by one or more zero bytes to fill exactly 32 bytes. The current C writer uses a 32-byte `char` array, so a generated label is NUL-terminated. A browser export must not claim a 32-byte non-NUL label. Labels must not contain CR or LF in the native text manifest.

```text
header = event_id_le64 || trigger_ts_ns_le64 || first_seq_le64 ||
         last_seq_le64 || bytes_le64 || sealed_ts_ns_le64 ||
         type_le32 || frame_count_le32 || post_target_le32 ||
         dropped_frames_le32                 /* 64 bytes total */

material = "BBD1/MANIFEST/v1" ||
           header ||
           padded_label[32] ||
           chain_root[32] ||
           initial_chain[32]

manifest_mac = HMAC-SHA256(
    device_key,
    SHA-256(material)
)
```

`dropped_frames` is computed by the core as:

```text
span = last_seq - first_seq + 1
dropped_frames = span > frame_count ? span - frame_count : 0
```

It is part of the authenticated header, so an attacker cannot silently rewrite a gap as a clean sequence.

## 4. Native sealer attestation

The isolated sealer writes `seal.txt` after receiving one `BB_MSG_SEAL` message. Its MAC uses the same device key in this prototype but a separate domain and a different field set. It attests that a separate process received this event window and manifest MAC; it is not an asymmetric signature and does not independently recompute the frames.

| Header offset | Size | Field | Encoding |
|---:|---:|---|---|
| 0 | 8 | `event_id` | unsigned 64-bit little-endian |
| 8 | 8 | `first_seq` | unsigned 64-bit little-endian |
| 16 | 8 | `last_seq` | unsigned 64-bit little-endian |
| 24 | 8 | `sealed_ts_ns` | unsigned 64-bit little-endian |
| 32 | 4 | `frame_count` | unsigned 32-bit little-endian |
| 36 | 4 | `dropped_frames` | unsigned 32-bit little-endian |

```text
header = event_id_le64 || first_seq_le64 || last_seq_le64 ||
         sealed_ts_ns_le64 || frame_count_le32 || dropped_frames_le32

material = "BBD1/QNX/SEAL/v2" ||
           header ||
           chain_root[32] ||
           manifest_mac[32]

attestation_mac = HMAC-SHA256(
    device_key,
    SHA-256(material)
)
```

The native verifier additionally requires that the repeated values in `manifest.txt` and `seal.txt` are byte-for-byte equal before checking the attestation MAC.

## 5. Native bundle layout

```text
events/<event_id>/
  frames.bin     fixed 120-byte records
  manifest.txt   key=value ASCII, one value per line
  seal.txt       key=value ASCII, one value per line
  media/         optional: media files referenced by media_ manifest lines
```

`manifest.txt` has this field set for `blackbox-dash-qnx/v2`:

```text
format=blackbox-dash-qnx/v2
event_id=...
trigger_type=...
trigger_ts_ns=...
sealed_ts_ns=...
label=...
first_seq=...
last_seq=...
frame_count=...
dropped_frames=...
post_target=...
bytes=...
initial_chain=<64 hex chars>
chain_root=<64 hex chars>
manifest_mac=<64 hex chars>
media_<seq>=<name>:<sha256>   # zero or more; one per media-bound frame
```

`media_<seq>=<name>:<sha256>` lines bind a media file to a frame: `<seq>` is the decimal frame sequence number, `<name>` is the file name inside the bundle's `media/` directory (no path separators, no `:`), and `<sha256>` is the lowercase hex SHA-256 of the file's exact bytes. The verifier must re-hash the referenced file and require an exact match to both the manifest line and the frame's payload digest. These lines are **not** covered by the manifest MAC (unknown keys contribute nothing to the MAC); their authenticity comes from the frame digest binding and the file bytes themselves.

`seal.txt` has this field set for `blackbox-dash-qnx-seal/v1`:

```text
format=blackbox-dash-qnx-seal/v1
event_id=...
first_seq=...
last_seq=...
sealed_ts_ns=...
frame_count=...
dropped_frames=...
chain_root=<64 hex chars>
manifest_mac=<64 hex chars>
attestation_mac=<64 hex chars>
```

The parser rejects duplicate keys, missing required keys, unknown line syntax, and a frames file whose size is not a multiple of 120. Unknown keys are ignored and contribute nothing to the MAC; they must not be treated as authenticated data. `media_` lines are validated by the mediaBinding check: a malformed line (no `:`, empty name, non-numeric seq), a reference to a frame outside the event, a missing media file, or a hash mismatch is a verification failure.

## 6. Browser bundle JSON

The browser export format is `blackbox-dash-browser-twin/v2`.

```json
{
  "format": "blackbox-dash-browser-twin/v2",
  "warning": "DEMO KEY. ...",
  "generated_at": "2026-12-02T16:00:00.000Z",
  "event": {
    "id": "4774453532210233345",
    "label": "Traffic-stop sample",
    "type": 3,
    "state": 1,
    "trigger_ts_ns": "...",
    "sealed_ts_ns": "...",
    "first_seq": 21,
    "last_seq": 68,
    "frame_count": 48,
    "dropped_frames": 0,
    "bytes": 8422,
    "chain_root": "<64 hex chars>",
    "manifest_mac": "<64 hex chars>",
    "initial_chain": "<64 hex chars>",
    "post_target": 8,
    "verified": true
  },
  "frames": [
    {
      "seq": "21",
      "ts_ns": "...",
      "size_bytes": 176,
      "latency_us": 698,
      "payload_encoding": "utf-8",
      "payload": "{\"v\":1,...}",
      "sha256": "<64 hex chars>",
      "chain_before": "<64 hex chars>",
      "frame_mac": "<64 hex chars>"
    }
  ],
  "visual_evidence": [
    {
      "seq": "21",
      "sha256": "<64 hex chars>",
      "mime": "image/jpeg",
      "width": 640,
      "height": 360,
      "encoding": "base64",
      "data": "/9j/4AAQSkZJRgABAQ..."
    }
  ]
}
```

`warning`, `generated_at`, and `verified` are presentation fields and are **not covered by the manifest MAC**. Never use them as the trust decision. The verifier must recompute all checks.

`blackbox-dash-browser-twin/v1` is accepted for backward compatibility but does not contain `payload` fields, so it cannot demonstrate payload-byte integrity; its `payloadDigests` check is vacuous. New exports use v2.

### Visual evidence attachment (browser v2)

`visual_evidence` is an optional array in a v2 browser bundle. The browser twin emits at most one entry per trigger. An entry contains:

| Field | Required | Meaning |
|---|---|---|
| `seq` | yes | Decimal sequence string identifying the signed anchor frame |
| `sha256` | yes | SHA-256 of the decoded JPEG bytes, 64 hex characters |
| `mime` | yes | Exactly `image/jpeg` |
| `width`, `height` | yes | Positive integer pixel dimensions; the twin uses 640×360 |
| `encoding` | yes | Exactly `base64` |
| `data` | yes | Non-empty, canonical padded base64 of the JPEG bytes |

The attachment bytes are not independently signed. Their integrity comes from a digest committed inside a signed frame payload. The anchor frame's `payload` is a UTF-8 JSON string containing at least:

```json
{
  "visual_sha256": "<64 hex chars>",
  "visual_mime": "image/jpeg",
  "visual_width": 640,
  "visual_height": 360,
  "visual_bytes": 13071
}
```

The normal frame MAC authenticates this JSON payload string. For every v2 bundle, a verifier must:

1. Require `visual_evidence` to be an array when present and reject duplicate attachment sequences.
2. Decode each base64 attachment and require its SHA-256 to equal the attachment's `sha256`.
3. Find the frame whose `seq` equals the attachment `seq`; the frame must exist in the exported window.
4. Parse the frame's signed payload and require `visual_sha256`, `visual_mime`, `visual_width`, and `visual_height` to equal the attachment values. When `visual_bytes` is present, require it to equal the decoded byte length.
5. Reject a frame that references a missing attachment, an attachment that is not referenced by any frame, an unsupported MIME type, invalid dimensions, or malformed base64.

Once those checks pass, the exported JPEG bytes and metadata are bound to the authenticated frame payload. This does not prove that the image came from a camera or that it depicts a real event. The native QNX bundle binds real media files through `media_` manifest lines: the capture hashes actual file bytes, the recorder copies each referenced file into the bundle's `media/` directory, and the native verifier's `mediaBinding` check re-hashes the files and requires an exact match to both the manifest line and the frame digest. The native media files are synthetic test JPEGs, not camera footage.

Example vector from `web/samples/clean.json` (generated from the public demo key):

```text
event_id       4774453532210233345
label          Traffic-stop sample
frame_count    48
first_seq      21
last_seq       68
bytes          8422
chain_root     79f72b58d1d48f3a66b9be799638e971b009042ed569598c59985e67b0c64f0e
manifest_mac   a373ae65c148554695d87d4163fc106e7ae34a788ee0602150b9ade59d652f67
```

The tampered sample changes one payload character while retaining the old digest and MACs. Its expected result is `payloadDigests = FAIL`, `frameChain = PASS`, `eventRoot = PASS`, `manifestMac = PASS`, and overall rejection. This is a useful distinction: the payload check catches a changed human-readable body even when the signer was not involved.

## 7. Verification algorithm

A verifier must perform the following operations without reusing the recorder's `bb_verify_event` result:

1. Parse the container and validate the format and required fields.
2. Confirm frame count, first/last sequence, byte totals, and dropped-frame accounting.
3. For every v2 frame, hash the UTF-8 payload, compare it to `sha256`, and compare its byte length to `size_bytes`.
4. Validate every `visual_evidence` attachment, re-hash its JPEG bytes, and require the MIME type, dimensions, byte count, and sequence to match the signed anchor payload. Reject missing and unreferenced attachments.
5. Start with `initial_chain`; for each frame, compare `chain_before`, recompute `frame_mac`, and advance the chain.
6. Compare the final chain value to `chain_root`.
7. Recompute the manifest MAC over the exact canonical fields and compare it to `manifest_mac`.
8. For the native format, require matching manifest/seal metadata and verify `attestation_mac` with the sealer domain.
9. Reject on the first failed check, while still displaying all checks that can be evaluated independently.

The browser and Node implementations follow this sequence independently and are compared in `tests/test_wasm.mjs`. Visual-attachment acceptance and adversarial image cases are exercised in `tests/browser_test.mjs`. The native verifier additionally checks the sealer attestation in `tools/verify-native.mjs`.

## 8. Known-answer vectors

The C test suite includes:

```text
SHA-256("abc") =
ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad

HMAC-SHA256("key", "The quick brown fox jumps over the lazy dog") =
f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8
```

The attestation vector in `tests/test_core.c` covers the native sealer domain and header. The host fixture in `tests/export_native_fixture.c` produces a complete native-format event that the Node verifier must accept and then reject after a single frame byte flip, a manifest label change, or an attestation change.

## 9. Format evolution

Do not add or reorder authenticated fields without changing the domain or format version. The verifier's job is to fail closed when an unknown format or malformed field appears. A future version should include a key identifier and device identity in the authenticated manifest rather than adding unauthenticated fields to the JSON envelope.
