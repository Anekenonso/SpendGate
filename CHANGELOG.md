# Changelog
## Unreleased
- README status corrected: 19 tests; devnet adapter shipped, remaining
  gaps listed honestly.
- Devnet RPC simulation adapter (`DevnetSimulator`): simulateTransaction
  + pre/post lamport diffing, honest `devnet-rpc-simulation` labelling,
  fail-closed on missing/RPC-error/unaccounted movements. No signing.
- CI workflow (tests + demo + example on Node 22).
- SECURITY.md threat model; standalone refund-agent example.
## 0.1.0 — 2026-12-19
- Prototype: policy engine, mock simulator, approval queue, stop button,
  decision log, 15 tests.
