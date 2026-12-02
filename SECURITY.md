# Security policy

BlackBox Dash is a hackathon prototype. It is not certified legal evidence, a
safety-certified automotive component, or ready for production deployment.

## Demo key

The browser twin ships a deliberately public demo key so the verification flow
is reproducible. It provides no security against a motivated forger. Never use
the demo key for real incident evidence.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting for this repository instead
of opening a public issue with exploit details. Include the affected file or
bundle format, reproduction steps, and the impact you believe is possible.

## Relevant boundaries

- The QNX recorder owns the in-memory ring and evidence chain.
- The dashboard is outside the evidence path.
- HMAC is symmetric authentication, not a public-key signature.
- The native sealer is a process boundary, not independent key custody.
- The recorder itself is not HAM-supervised in this version.
- Native QNX scheduling, HAM recovery, camera capture, and power-loss survival
  remain pending until measured with a licensed QNX SDP/QSTI environment.

The complete claim ledger is in [docs/PROOF.md](docs/PROOF.md).
