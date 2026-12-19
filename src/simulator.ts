import type {
  ProposedTransaction,
  SimulationResult,
  Movement,
} from "./types.ts";

/**
 * A simulator answers one question: if this transaction executed, whose
 * balances would actually move, and by how much?
 *
 * The guard trusts THIS, never the agent's description of its own payment.
 * An agent can be talked into lying about what it is paying; simulated
 * balance movements cannot be argued with.
 */
export interface Simulator {
  simulate(tx: ProposedTransaction): Promise<SimulationResult>;
}

/**
 * MockSimulator — PROTOTYPE ONLY.
 *
 * It derives movements from the decoded `transfer` field of each
 * instruction. It does not touch any network, devnet included. It exists so
 * the policy engine and its tests run offline and deterministically.
 *
 * A production adapter replaces this with real devnet/mainnet RPC
 * simulation (simulateTransaction + pre/post balance diffing). The guard
 * does not care which one it is talking to — but every decision records
 * the source, so nobody can mistake a mock for the chain.
 */
export class MockSimulator implements Simulator {
  async simulate(tx: ProposedTransaction): Promise<SimulationResult> {
    const movements: Movement[] = [];
    let incomplete = false;

    for (const ix of tx.instructions) {
      if (!ix.transfer) {
        // An instruction we cannot account for. Say so; the guard will
        // fail closed rather than guess.
        incomplete = true;
        continue;
      }
      movements.push({
        from: ix.transfer.from,
        to: ix.transfer.to,
        amount: ix.transfer.amount,
        mint: ix.transfer.mint,
      });
    }

    return { source: "mock-simulator", movements, incomplete };
  }
}
