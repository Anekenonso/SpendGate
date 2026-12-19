/**
 * Core types. Shapes deliberately mirror a Solana transaction closely enough
 * that a real adapter (web3.js / @solana/kit) can map onto them 1:1, while
 * this prototype runs with zero dependencies and no network.
 */

export interface Instruction {
  /** Program this instruction calls, e.g. the System Program id. */
  programId: string;
  /** Accounts the instruction touches. */
  accounts: string[];
  /**
   * Decoded intent, when known. A real adapter fills this from instruction
   * decoding; anything it cannot decode must be left undefined, and the
   * guard fails closed on it.
   */
  transfer?: {
    from: string;
    to: string;
    /** Lamports for native SOL; smallest unit for SPL tokens. */
    amount: number;
    /** SPL mint address. Undefined means native SOL. */
    mint?: string;
  };
}

export interface ProposedTransaction {
  /** Unique id / nonce. Replays of the same id are refused. */
  id: string;
  /** What the agent *claims* this transaction does. Never trusted. */
  agentDescription: string;
  instructions: Instruction[];
  /** Base64 serialized transaction, required by DevnetSimulator. */
  serializedTransaction?: string;
  /** Accounts whose balances simulation should diff. */
  accountKeys?: string[];
}

/** One actual balance movement, as read from simulation — not from the agent. */
export interface Movement {
  from: string;
  to: string;
  amount: number;
  mint?: string;
}

export interface SimulationResult {
  /** Where the movements came from. Honest labelling, always. */
  source: "mock-simulator" | "devnet-rpc-simulation";
  movements: Movement[];
  /** True if simulation could not fully account for the transaction. */
  incomplete: boolean;
  error?: string;
}

export type DecisionStatus = "approved" | "refused" | "pending_approval";

export interface Decision {
  id: string;
  transactionId: string;
  timestamp: number;
  status: DecisionStatus;
  /** Machine-readable reason codes, e.g. OVERSPEND_LIMIT, LOOKALIKE_RECIPIENT. */
  reasons: string[];
  /** Movements the decision was based on (from simulation). */
  movements: Movement[];
  simulationSource: SimulationResult["source"];
  /** Set when a human resolved a pending approval. */
  resolvedBy?: "human_approved" | "human_rejected";
}

export interface Policy {
  /** The agent wallet this policy guards. Only outflows from it are policed. */
  agentWallet: string;
  /** Hard cap on total outflow in a single transaction. */
  perTransactionLimit: number;
  /**
   * Rolling-window cap across transactions. This is the anti-split rule:
   * ten small payments that add up past the limit are refused just like
   * one big one.
   */
  rollingWindow: { windowMs: number; limit: number };
  /** Exact recipient addresses the agent may pay. No fuzzy matching, ever. */
  approvedRecipients: string[];
  /** Exact program ids the agent may call. Anything else fails closed. */
  approvedPrograms: string[];
  /** Approved SPL mints. Native SOL is always represented as undefined mint. */
  approvedMints: string[];
  /** Outflows above this (but within hard limits) wait for a human. */
  humanApprovalAbove: number;
}
