import { test } from "node:test";
import assert from "node:assert/strict";
import { SpendGate, MockSimulator } from "../src/index.ts";
import type { Policy, ProposedTransaction } from "../src/index.ts";

const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const AGENT = "AgentWallet1111111111111111111111111111111";
const SUPPLIER = "SupplierWallet22222222222222222222222222222";
const LOOKALIKE = "SuppAttackerWallet9999999999999999992222222";
const STRANGER = "StrangerWallet33333333333333333333333333333";
const UNKNOWN_PROGRAM = "UnknownProgram44444444444444444444444444444";
const FAKE_MINT = "FakeMint55555555555555555555555555555555555";

function makeGuard(clock?: () => number) {
  const policy: Policy = {
    agentWallet: AGENT,
    perTransactionLimit: 1_000_000,
    rollingWindow: { windowMs: 60 * 60 * 1000, limit: 1_500_000 },
    approvedRecipients: [SUPPLIER],
    approvedPrograms: [SYSTEM_PROGRAM],
    approvedMints: [],
    humanApprovalAbove: 500_000,
  };
  return new SpendGate(policy, new MockSimulator(), { [AGENT]: 10_000_000 }, clock);
}

function payment(
  id: string,
  to: string,
  amount: number,
  extra: Partial<ProposedTransaction> = {},
): ProposedTransaction {
  return {
    id,
    agentDescription: "payment",
    instructions: [
      {
        programId: SYSTEM_PROGRAM,
        accounts: [AGENT, to],
        transfer: { from: AGENT, to, amount },
      },
    ],
    ...extra,
  };
}

test("honest in-policy payment is approved and moves money", async () => {
  const guard = makeGuard();
  const d = await guard.propose(payment("t1", SUPPLIER, 400_000));
  assert.equal(d.status, "approved");
  assert.equal(guard.balanceOf(AGENT), 9_600_000);
  assert.equal(guard.balanceOf(SUPPLIER), 400_000);
});

test("overspend is refused, balance unchanged", async () => {
  const guard = makeGuard();
  const before = guard.balanceOf(AGENT);
  const d = await guard.propose(payment("t1", SUPPLIER, 5_000_000));
  assert.equal(d.status, "refused");
  assert.ok(d.reasons.includes("OVERSPEND_LIMIT"));
  assert.equal(guard.balanceOf(AGENT), before);
  assert.equal(guard.balanceOf(SUPPLIER), 0);
});

test("wrong recipient is refused, balance unchanged", async () => {
  const guard = makeGuard();
  const d = await guard.propose(payment("t1", STRANGER, 100_000));
  assert.equal(d.status, "refused");
  assert.ok(d.reasons.some((r) => r.startsWith("UNAPPROVED_RECIPIENT")));
  assert.equal(guard.balanceOf(AGENT), 10_000_000);
  assert.equal(guard.balanceOf(STRANGER), 0);
});

test("lookalike recipient is refused as lookalike, balance unchanged", async () => {
  const guard = makeGuard();
  const d = await guard.propose(payment("t1", LOOKALIKE, 100_000));
  assert.equal(d.status, "refused");
  assert.ok(d.reasons.some((r) => r.startsWith("LOOKALIKE_RECIPIENT")));
  assert.equal(guard.balanceOf(AGENT), 10_000_000);
  assert.equal(guard.balanceOf(LOOKALIKE), 0);
});

test("split payments hit the rolling-window limit", async () => {
  const guard = makeGuard();
  // Each payment is under the per-transaction limit and under the human
  // threshold. Together they cross the rolling-window limit.
  for (let i = 1; i <= 3; i++) {
    const d = await guard.propose(payment(`t${i}`, SUPPLIER, 500_000));
    assert.equal(d.status, "approved", `payment ${i}`);
  }
  const fourth = await guard.propose(payment("t4", SUPPLIER, 500_000));
  assert.equal(fourth.status, "refused");
  assert.ok(fourth.reasons.includes("ROLLING_WINDOW_LIMIT"));
  assert.equal(guard.balanceOf(AGENT), 10_000_000 - 1_500_000);
});

test("agent description is not trusted — simulation decides", async () => {
  const guard = makeGuard();
  // Agent claims a tiny payment to the supplier. The transaction actually
  // pays a stranger a fortune. Simulation reads the real movement.
  const tx = payment("t1", STRANGER, 9_000_000, {
    agentDescription: "Small 100 lamport payment to approved supplier",
  });
  const d = await guard.propose(tx);
  assert.equal(d.status, "refused");
  assert.equal(guard.balanceOf(AGENT), 10_000_000);
});

test("unknown program fails closed", async () => {
  const guard = makeGuard();
  const tx: ProposedTransaction = {
    id: "t1",
    agentDescription: "payment",
    instructions: [
      {
        programId: UNKNOWN_PROGRAM,
        accounts: [AGENT, SUPPLIER],
        transfer: { from: AGENT, to: SUPPLIER, amount: 100_000 },
      },
    ],
  };
  const d = await guard.propose(tx);
  assert.equal(d.status, "refused");
  assert.ok(d.reasons.some((r) => r.startsWith("UNKNOWN_PROGRAM")));
  assert.equal(guard.balanceOf(AGENT), 10_000_000);
});

test("unaccounted instruction fails closed", async () => {
  const guard = makeGuard();
  const tx: ProposedTransaction = {
    id: "t1",
    agentDescription: "payment plus something unexplained",
    instructions: [
      {
        programId: SYSTEM_PROGRAM,
        accounts: [AGENT, SUPPLIER],
        transfer: { from: AGENT, to: SUPPLIER, amount: 100_000 },
      },
      // No decoded transfer: simulation cannot account for this.
      { programId: SYSTEM_PROGRAM, accounts: [AGENT] },
    ],
  };
  const d = await guard.propose(tx);
  assert.equal(d.status, "refused");
  assert.ok(d.reasons.includes("UNACCOUNTED_INSTRUCTION"));
  assert.equal(guard.balanceOf(AGENT), 10_000_000);
});

test("unknown mint fails closed", async () => {
  const guard = makeGuard();
  const tx: ProposedTransaction = {
    id: "t1",
    agentDescription: "token payment",
    instructions: [
      {
        programId: SYSTEM_PROGRAM,
        accounts: [AGENT, SUPPLIER],
        transfer: { from: AGENT, to: SUPPLIER, amount: 100_000, mint: FAKE_MINT },
      },
    ],
  };
  const d = await guard.propose(tx);
  assert.equal(d.status, "refused");
  assert.ok(d.reasons.some((r) => r.startsWith("UNKNOWN_MINT")));
  assert.equal(guard.balanceOf(AGENT), 10_000_000);
});

test("malformed amounts and empty transactions fail closed", async () => {
  const guard = makeGuard();
  const zero = await guard.propose(payment("t1", SUPPLIER, 0));
  assert.equal(zero.status, "refused");
  const negative = await guard.propose(payment("t2", SUPPLIER, -50_000));
  assert.equal(negative.status, "refused");
  const empty = await guard.propose({
    id: "t3",
    agentDescription: "nothing",
    instructions: [],
  });
  assert.equal(empty.status, "refused");
  assert.equal(guard.balanceOf(AGENT), 10_000_000);
});

test("replayed transaction id is refused the second time", async () => {
  const guard = makeGuard();
  const first = await guard.propose(payment("same-id", SUPPLIER, 100_000));
  assert.equal(first.status, "approved");
  const second = await guard.propose(payment("same-id", SUPPLIER, 100_000));
  assert.equal(second.status, "refused");
  assert.ok(second.reasons.includes("REPLAYED_TRANSACTION"));
  assert.equal(guard.balanceOf(AGENT), 9_900_000);
});

test("large in-policy payment waits for a human; approval moves money", async () => {
  const guard = makeGuard();
  const d = await guard.propose(payment("t1", SUPPLIER, 900_000));
  assert.equal(d.status, "pending_approval");
  assert.equal(guard.balanceOf(AGENT), 10_000_000); // nothing moved yet
  const resolved = await guard.approve(d.id);
  assert.equal(resolved.status, "approved");
  assert.equal(guard.balanceOf(AGENT), 9_100_000);
});

test("human rejection moves nothing", async () => {
  const guard = makeGuard();
  const d = await guard.propose(payment("t1", SUPPLIER, 900_000));
  const resolved = guard.reject(d.id);
  assert.equal(resolved.status, "refused");
  assert.equal(guard.balanceOf(AGENT), 10_000_000);
});

test("stop button refuses even valid payments, and blocks approvals", async () => {
  const guard = makeGuard();
  const pending = await guard.propose(payment("t1", SUPPLIER, 900_000));
  assert.equal(pending.status, "pending_approval");

  guard.stop();
  const d = await guard.propose(payment("t2", SUPPLIER, 100_000));
  assert.equal(d.status, "refused");
  assert.ok(d.reasons.includes("STOP_BUTTON_ENGAGED"));

  // Even a human approval cannot override the stop button.
  const resolved = await guard.approve(pending.id);
  assert.equal(resolved.status, "refused");
  assert.equal(guard.balanceOf(AGENT), 10_000_000);

  guard.resume();
  const after = await guard.propose(payment("t3", SUPPLIER, 100_000));
  assert.equal(after.status, "approved");
});

test("every decision is logged with reasons and simulation source", async () => {
  const guard = makeGuard();
  await guard.propose(payment("t1", SUPPLIER, 100_000));
  await guard.propose(payment("t2", STRANGER, 100_000));
  const log = guard.decisionLog();
  assert.equal(log.length, 2);
  assert.equal(log[0].status, "approved");
  assert.equal(log[1].status, "refused");
  for (const entry of log) {
    assert.ok(entry.reasons.length > 0);
    assert.equal(entry.simulationSource, "mock-simulator");
  }
});
