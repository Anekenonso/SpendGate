import type {
  Policy,
  ProposedTransaction,
  Decision,
  Movement,
} from "./types.ts";
import type { Simulator } from "./simulator.ts";
import { evaluatePolicy } from "./policy.ts";

/**
 * SpendGate sits between an AI agent and its wallet.
 *
 * The agent only ever *proposes* a transaction. The guard simulates it,
 * reads the actual movements, checks fixed rules, and decides:
 * approved, refused, or waiting on a human. The agent never approves
 * its own payment.
 *
 * Balances here are a mock ledger for the prototype demo/tests — in
 * production, "applying" a decision means signing and submitting the
 * transaction, and only then. Refused and pending decisions move nothing.
 */
export class SpendGate {
  private policy: Policy;
  private simulator: Simulator;
  private balances: Map<string, number>;
  private log: Decision[] = [];
  private pending = new Map<string, { tx: ProposedTransaction; decision: Decision }>();
  private seenTransactionIds = new Set<string>();
  private outflowHistory: { timestamp: number; amount: number }[] = [];
  private frozen = false;
  private clock: () => number;

  constructor(
    policy: Policy,
    simulator: Simulator,
    openingBalances: Record<string, number> = {},
    clock: () => number = () => Date.now(),
  ) {
    this.policy = policy;
    this.simulator = simulator;
    this.balances = new Map(Object.entries(openingBalances));
    this.clock = clock;
  }

  /** The stop button. While frozen, every proposal is refused. */
  stop(): void {
    this.frozen = true;
  }

  resume(): void {
    this.frozen = false;
  }

  isFrozen(): boolean {
    return this.frozen;
  }

  balanceOf(address: string): number {
    return this.balances.get(address) ?? 0;
  }

  decisionLog(): Decision[] {
    return [...this.log];
  }

  pendingApprovals(): Decision[] {
    return [...this.pending.values()].map((p) => p.decision);
  }

  async propose(tx: ProposedTransaction): Promise<Decision> {
    const now = this.clock();
    const simulation = await this.simulator.simulate(tx);
    const verdict = evaluatePolicy(
      this.policy,
      tx,
      simulation,
      this.outflowHistory,
      now,
    );

    const reasons = [...verdict.refusals];
    if (this.frozen) reasons.unshift("STOP_BUTTON_ENGAGED");
    if (tx.id && this.seenTransactionIds.has(tx.id)) {
      reasons.push("REPLAYED_TRANSACTION");
    }
    if (tx.id) this.seenTransactionIds.add(tx.id);

    let status: Decision["status"];
    if (reasons.length > 0) {
      status = "refused";
    } else if (verdict.needsHumanApproval) {
      status = "pending_approval";
      reasons.push("HUMAN_APPROVAL_REQUIRED");
    } else {
      status = "approved";
      reasons.push("WITHIN_POLICY");
    }

    const decision: Decision = {
      id: `decision-${this.log.length + 1}`,
      transactionId: tx.id,
      timestamp: now,
      status,
      reasons,
      movements: simulation.movements,
      simulationSource: simulation.source,
    };
    this.log.push(decision);

    if (status === "approved") {
      this.applyMovements(simulation.movements, now);
    } else if (status === "pending_approval") {
      this.pending.set(decision.id, { tx, decision });
    }
    // Refused: nothing moves. That is the whole point.
    return decision;
  }

  /**
   * A human approves a pending payment. Hard policy is re-checked at
   * approval time — the stop button and rolling window may have changed
   * since the proposal — so approval can still end in refusal.
   */
  async approve(decisionId: string): Promise<Decision> {
    const entry = this.pending.get(decisionId);
    if (!entry) throw new Error(`No pending approval: ${decisionId}`);
    this.pending.delete(decisionId);

    const now = this.clock();
    const simulation = await this.simulator.simulate(entry.tx);
    const verdict = evaluatePolicy(
      this.policy,
      entry.tx,
      simulation,
      this.outflowHistory,
      now,
    );

    const reasons = [...verdict.refusals];
    if (this.frozen) reasons.unshift("STOP_BUTTON_ENGAGED");

    if (reasons.length > 0) {
      entry.decision.status = "refused";
      entry.decision.reasons = reasons;
      entry.decision.resolvedBy = "human_approved";
      return entry.decision;
    }

    entry.decision.status = "approved";
    entry.decision.reasons = ["HUMAN_APPROVED", "WITHIN_POLICY"];
    entry.decision.resolvedBy = "human_approved";
    this.applyMovements(simulation.movements, now);
    return entry.decision;
  }

  reject(decisionId: string): Decision {
    const entry = this.pending.get(decisionId);
    if (!entry) throw new Error(`No pending approval: ${decisionId}`);
    this.pending.delete(decisionId);
    entry.decision.status = "refused";
    entry.decision.reasons = ["HUMAN_REJECTED"];
    entry.decision.resolvedBy = "human_rejected";
    return entry.decision;
  }

  private applyMovements(movements: Movement[], now: number): void {
    for (const m of movements) {
      this.balances.set(m.from, this.balanceOf(m.from) - m.amount);
      this.balances.set(m.to, this.balanceOf(m.to) + m.amount);
      if (m.from === this.policy.agentWallet) {
        this.outflowHistory.push({ timestamp: now, amount: m.amount });
      }
    }
  }
}
