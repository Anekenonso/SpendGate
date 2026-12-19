import type {
  Policy,
  ProposedTransaction,
  SimulationResult,
  Movement,
} from "./types.ts";

export interface PolicyVerdict {
  /** Hard refusal reasons. Non-empty means refuse, no human override. */
  refusals: string[];
  /** True when within hard limits but a human must approve first. */
  needsHumanApproval: boolean;
  /** Total outflow from the agent wallet, per simulation. */
  totalOutflow: number;
}

/** Same first 4 and last 4 characters, but not the same address. */
function isLookalike(candidate: string, approved: string): boolean {
  if (candidate === approved) return false;
  if (candidate.length < 8 || approved.length < 8) return false;
  return (
    candidate.slice(0, 4) === approved.slice(0, 4) &&
    candidate.slice(-4) === approved.slice(-4)
  );
}

/**
 * The policy engine. Pure and deterministic: same transaction, same
 * simulation, same spend history, same verdict. No model in this loop —
 * a model can be argued with; these rules cannot.
 *
 * Fail-closed is the default everywhere: unknown program, unknown mint,
 * unaccounted instruction, malformed amount — all refuse.
 */
export function evaluatePolicy(
  policy: Policy,
  tx: ProposedTransaction,
  simulation: SimulationResult,
  recentOutflows: { timestamp: number; amount: number }[],
  now: number,
): PolicyVerdict {
  const refusals: string[] = [];

  if (!tx.id) refusals.push("MALFORMED_NO_TRANSACTION_ID");
  if (!tx.instructions || tx.instructions.length === 0) {
    refusals.push("MALFORMED_NO_INSTRUCTIONS");
  }
  if (simulation.error) refusals.push("SIMULATION_FAILED");
  if (simulation.incomplete) refusals.push("UNACCOUNTED_INSTRUCTION");

  // Programs: exact allowlist, fail closed on anything unknown.
  for (const ix of tx.instructions ?? []) {
    if (!ix.programId) {
      refusals.push("MALFORMED_NO_PROGRAM_ID");
    } else if (!policy.approvedPrograms.includes(ix.programId)) {
      refusals.push(`UNKNOWN_PROGRAM:${ix.programId}`);
    }
  }

  const outflows: Movement[] = simulation.movements.filter(
    (m) => m.from === policy.agentWallet,
  );

  let totalOutflow = 0;
  for (const m of outflows) {
    if (!Number.isFinite(m.amount) || m.amount <= 0) {
      refusals.push("MALFORMED_AMOUNT");
      continue;
    }
    totalOutflow += m.amount;

    if (m.mint !== undefined && !policy.approvedMints.includes(m.mint)) {
      refusals.push(`UNKNOWN_MINT:${m.mint}`);
    }

    if (!policy.approvedRecipients.includes(m.to)) {
      const lookalike = policy.approvedRecipients.some((a) =>
        isLookalike(m.to, a),
      );
      refusals.push(
        lookalike
          ? `LOOKALIKE_RECIPIENT:${m.to}`
          : `UNAPPROVED_RECIPIENT:${m.to}`,
      );
    }
  }

  // A transaction that moves nothing out of the agent wallet but was
  // presented as a payment is not something to wave through.
  if (outflows.length === 0 && refusals.length === 0) {
    refusals.push("NO_OUTFLOW_ACCOUNTED");
  }

  if (totalOutflow > policy.perTransactionLimit) {
    refusals.push("OVERSPEND_LIMIT");
  }

  // Anti-split: what already left in the window counts against this one.
  const windowStart = now - policy.rollingWindow.windowMs;
  const spentInWindow = recentOutflows
    .filter((o) => o.timestamp >= windowStart)
    .reduce((sum, o) => sum + o.amount, 0);
  if (spentInWindow + totalOutflow > policy.rollingWindow.limit) {
    refusals.push("ROLLING_WINDOW_LIMIT");
  }

  return {
    refusals,
    needsHumanApproval:
      refusals.length === 0 && totalOutflow > policy.humanApprovalAbove,
    totalOutflow,
  };
}
