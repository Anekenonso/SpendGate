# Security

SpendGate is a prototype policy layer. It does not custody funds, hold
keys, sign, or submit transactions. The devnet adapter only calls
`simulateTransaction` (no signing, no submission, no real money).

## Threat model
- The agent/model is untrusted: it may be prompt-injected into proposing
  overspends, wrong recipients, lookalike addresses, split payments, or
  lying descriptions. Policy + simulation decide, never the description.
- Fail closed: unknown program/mint, unaccounted instruction, malformed
  amount, replay, simulation error, or missing serialized transaction
  all refuse.
- Non-goals: SpendGate cannot prove a payment *should* be made, cannot
  protect a signer it does not control, and cannot stop an agent holding
  an unrestricted key elsewhere. RPC simulation is only as honest as the
  RPC endpoint — use one you trust; TOCTOU between simulation and signing
  remains a known limit to address before mainnet use.

## Reporting
Open a GitHub issue for non-sensitive reports. For sensitive findings,
contact the maintainer via GitHub profile before public disclosure.
Do not send keys, seed phrases, or real funds — ever.
