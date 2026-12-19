# SpendGate

*Open-source rules between an AI agent and its Solana wallet.*

Everyone is building AI agents that can spend. Almost nobody is building
the reason a business can let them.

Give an agent a Solana wallet and one good lie can empty it. A customer
claims a double charge that never happened, the agent believes them, and
the refund is final before a human sees it. Telling the model to be
careful does not fix this. A model can be argued with. Rules outside the
model cannot.

**SpendGate is open-source rules that sit between an AI
agent and its Solana wallet.** The agent only proposes a payment. Fixed
rules decide:

- a **spending limit** it cannot cross — per transaction, and across a
  rolling window, so splitting one big payment into ten small ones
  does not work;
- an **approved list** of recipients, programs, and mints it may pay —
  exact matches only, and lookalike addresses are refused by name;
- **simulation before signing** — the guard reads the actual balance
  movements a transaction would cause, never the agent's description
  of its own payment;
- a **stop button** a human can hit at any time, which even a human
  approval cannot override;
- **human approval** for anything large, with hard policy re-checked
  at approval time;
- a **decision log** recording every approval and refusal with its
  reason.

The agent suggests. It never approves its own payment.

## Status — read this first

This is a **prototype**. Default runs offline with a **mock simulator**
and **mock ledger**. A **devnet RPC adapter** (`DevnetSimulator`) now
exists: `simulateTransaction` + pre/post balance diffing, no signing,
no submission, no keys, no real money. Every decision records its
simulation source (`mock-simulator` or `devnet-rpc-simulation`), so
nobody can mistake a mock for the chain.

What is real here: the policy engine, the fail-closed rules, the
approval queue, the stop button, the decision log, and 19 tests proving
the refusals leave balances unchanged. CI runs the tests, demo, and
example on every push.

What is not built yet: instruction decoding for real programs,
session-key scoping, SPL token-balance diffing in the devnet adapter,
and signing/submission. See SECURITY.md for the threat model and
CHANGELOG.md for releases. Example: `npm run example`.

## Why not just use allowances?

Solana already has allowance primitives (capped spending delegations),
and several projects build agent wallets with limits. This is not
another one of those. SpendGate is a **policy and verification layer
that sits on top**:

| | Allowance / capped wallet | SpendGate |
|---|---|---|
| Caps total spend | Yes | Yes — per transaction **and** rolling window (anti-split) |
| Restricts who can be paid | Sometimes | Exact recipient allowlist, lookalike detection |
| Restricts which programs/mints | Rarely | Exact program + mint allowlists, fail-closed on unknown |
| Checks what the transaction *actually* does | No | Simulation reads real movements, ignores the agent's story |
| Refuses malformed/unaccounted instructions | No | Fail-closed, always |
| Human approval queue | No | Yes, with policy re-checked at approval |
| Stop button | Sometimes | Yes — overrides everything, including approvals |
| Record of every refusal and why | No | Decision log with reason codes |
| Hosted server you must trust | Often | No — runs wherever your agent runs |

An allowance says "this agent may spend up to X." SpendGate answers
the harder question: "should *this specific payment*, to *this specific
recipient*, through *this specific program*, be allowed to sign right
now — and can you prove why?"

## Quick start

Requires Node.js >= 22.6 (uses native TypeScript support; zero
dependencies, nothing to install).

```bash
npm test       # 19 tests: overspend, wrong recipient, split, lookalike, devnet adapter, ...
npm run demo   # honest payment + four attacks, balances printed
```

## How it works

```ts
import { SpendGate, MockSimulator } from "./src/index.ts";

const guard = new SpendGate(
  {
    agentWallet: "AgentWallet...",
    perTransactionLimit: 1_000_000,               // lamports
    rollingWindow: { windowMs: 3_600_000, limit: 1_500_000 },
    approvedRecipients: ["SupplierWallet..."],
    approvedPrograms: ["11111111111111111111111111111111"], // System Program
    approvedMints: [],
    humanApprovalAbove: 500_000,
  },
  new MockSimulator(), // offline default — or DevnetSimulator for devnet RPC simulation
  { "AgentWallet...": 10_000_000 },
);

const decision = await guard.propose({
  id: "tx-1",
  agentDescription: "Pay supplier invoice #1042", // never trusted
  instructions: [/* ... */],
});
// decision.status: "approved" | "refused" | "pending_approval"
// decision.reasons: ["WITHIN_POLICY"] | ["OVERSPEND_LIMIT", ...]

guard.stop();    // freeze everything, immediately
guard.resume();
await guard.approve(decisionId);  // human approval, policy re-checked
guard.reject(decisionId);
guard.decisionLog();              // every decision, with reasons
```

## Fail-closed, everywhere

Unknown program, unknown mint, an instruction simulation cannot
account for, a malformed amount, a replayed transaction id, a payment
that moves nothing it claims to move — all refused. When in doubt, the
money does not move. That is the whole design.

## Honest limits

- This prototype proves the policy layer and devnet simulation, not
  full chain integration. Signing/submission, instruction decoding for
  real programs, session-key scoping, and SPL token-balance diffing in
  the devnet adapter are not built yet.
- A guard can only police a signer it controls. If the agent holds an
  unrestricted key elsewhere, no policy layer saves you.
- Rules bound what an agent *can* pay. They cannot prove a payment
  *should* be made — that is what the human approval queue is for.

## Licence

MIT. Use it, fork it, build on it.
