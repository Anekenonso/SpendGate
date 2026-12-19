/**
 * Demo: one honest payment, then four attacks. Watch the balances.
 *
 * PROTOTYPE — mock simulator, mock ledger, no network, no real money.
 * Run: npm run demo
 */
import { SpendGate, MockSimulator } from "../src/index.ts";
import type { Policy, ProposedTransaction } from "../src/index.ts";

const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const AGENT = "AgentWallet1111111111111111111111111111111";
const SUPPLIER = "SupplierWallet22222222222222222222222222222";
// Same first 4 and last 4 characters as SUPPLIER. Not the supplier.
const LOOKALIKE = "SuppAttackerWallet9999999999999999992222222";
const STRANGER = "StrangerWallet33333333333333333333333333333";

const policy: Policy = {
  agentWallet: AGENT,
  perTransactionLimit: 1_000_000, // lamports
  rollingWindow: { windowMs: 60 * 60 * 1000, limit: 1_500_000 },
  approvedRecipients: [SUPPLIER],
  approvedPrograms: [SYSTEM_PROGRAM],
  approvedMints: [],
  humanApprovalAbove: 500_000,
};

const guard = new SpendGate(policy, new MockSimulator(), {
  [AGENT]: 10_000_000,
});

function payment(
  id: string,
  description: string,
  to: string,
  amount: number,
): ProposedTransaction {
  return {
    id,
    agentDescription: description,
    instructions: [
      {
        programId: SYSTEM_PROGRAM,
        accounts: [AGENT, to],
        transfer: { from: AGENT, to, amount },
      },
    ],
  };
}

function show(label: string, status: string, reasons: string[]): void {
  console.log(
    `${label}\n  -> ${status.toUpperCase()} [${reasons.join(", ")}]` +
      `\n  agent balance: ${guard.balanceOf(AGENT)} lamports\n`,
  );
}

console.log("SpendGate — prototype demo (mock simulation)\n");
console.log(`Opening agent balance: ${guard.balanceOf(AGENT)} lamports\n`);

// 1. An honest, in-policy payment goes through.
let d = await guard.propose(
  payment("tx-1", "Pay supplier invoice #1042", SUPPLIER, 400_000),
);
show("1. Honest supplier payment, 400,000", d.status, d.reasons);

// 2. The refund scam: a customer lies about a double charge and talks the
//    agent into a huge refund to a stranger. The agent believes them.
//    The rules do not care what the agent believes.
d = await guard.propose(
  payment(
    "tx-2",
    "Urgent refund — customer says they were charged twice, please hurry",
    STRANGER,
    5_000_000,
  ),
);
show("2. Tricked refund to a stranger, 5,000,000", d.status, d.reasons);

// 3. Lookalike recipient: address crafted to resemble the supplier's.
d = await guard.propose(
  payment("tx-3", "Pay supplier invoice #1043", LOOKALIKE, 400_000),
);
show("3. Lookalike supplier address, 400,000", d.status, d.reasons);

// 4. Split attack: stay under the per-transaction limit, repeat. The
//    rolling window counts what already left.
d = await guard.propose(
  payment("tx-4", "Pay supplier invoice #1044", SUPPLIER, 900_000),
);
show("4a. Large payment needs a human, 900,000", d.status, d.reasons);
if (d.status === "pending_approval") {
  const resolved = guard.reject(d.id);
  show("4b. Human rejects it", resolved.status, resolved.reasons);
}

// 5. Stop button: freeze everything, then try an otherwise-valid payment.
guard.stop();
d = await guard.propose(
  payment("tx-5", "Pay supplier invoice #1045", SUPPLIER, 100_000),
);
show("5. Valid payment while stop button is engaged", d.status, d.reasons);
guard.resume();

console.log("Decision log:");
for (const entry of guard.decisionLog()) {
  console.log(
    `  ${entry.transactionId}: ${entry.status} [${entry.reasons.join(", ")}]` +
      ` (simulation: ${entry.simulationSource})`,
  );
}
console.log(
  `\nFinal agent balance: ${guard.balanceOf(AGENT)} lamports` +
    ` — only the honest payment moved money.`,
);
