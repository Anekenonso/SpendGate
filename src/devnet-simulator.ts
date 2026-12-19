import type { ProposedTransaction, SimulationResult, Movement } from "./types.ts";
import type { Simulator } from "./simulator.ts";

/**
 * DevnetSimulator — real Solana devnet RPC simulation. No signing, no
 * submission, no keys, no real money: `simulateTransaction` only asks the
 * cluster what *would* happen.
 *
 * Honest labelling: every result carries source "devnet-rpc-simulation".
 * If the transaction has no serialized form, or RPC fails, or balances
 * cannot be diffed, the result is incomplete/errored and SpendGate
 * fails closed. It never falls back to trusting the agent's description.
 *
 * Caller supplies: tx.serializedTransaction (base64) and tx.accountKeys
 * (every account whose balance may move). We read pre-balances with
 * getMultipleAccounts, simulate with those accounts returned, and diff.
 * Native SOL movements are paired payer->payee by matching decreases to
 * increases; unmatched remainder (fees/rent) is reported incomplete
 * unless it is the fee payer's fee-sized remainder... in practice any
 * unpaired decrease is surfaced as a movement to "unaccounted" so policy
 * refuses it. Fail closed beats clever.
 */
export type FetchFn = (url: string, init: any) => Promise<any>;

export class DevnetSimulator implements Simulator {
  private rpcUrl: string;
  private fetchFn: FetchFn;
  constructor(rpcUrl = "https://api.devnet.solana.com", fetchFn?: FetchFn) {
    this.rpcUrl = rpcUrl;
    this.fetchFn = fetchFn ?? ((u, i) => fetch(u, i));
  }
  private async rpc(method: string, params: any[]): Promise<any> {
    const res = await this.fetchFn(this.rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const json = await res.json();
    if (json.error) throw new Error(`${method}: ${JSON.stringify(json.error)}`);
    return json.result;
  }
  async simulate(tx: ProposedTransaction): Promise<SimulationResult> {
    const base = { source: "devnet-rpc-simulation" as const, movements: [] as Movement[] };
    if (!tx.serializedTransaction || !tx.accountKeys?.length) {
      return { ...base, incomplete: true, error: "MISSING_SERIALIZED_TRANSACTION_OR_ACCOUNT_KEYS" };
    }
    try {
      const pre = await this.rpc("getMultipleAccounts", [tx.accountKeys, { encoding: "base64" }]);
      const preLamports: (number | null)[] = pre.value.map((a: any) => (a ? a.lamports : null));
      const sim = await this.rpc("simulateTransaction", [
        tx.serializedTransaction,
        { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true,
          accounts: { encoding: "base64", addresses: tx.accountKeys } },
      ]);
      if (sim.value.err) return { ...base, incomplete: true, error: `SIMULATION_ERR:${JSON.stringify(sim.value.err)}` };
      const post: (number | null)[] = (sim.value.accounts ?? []).map((a: any) => (a ? a.lamports : null));
      if (post.length !== tx.accountKeys.length) return { ...base, incomplete: true, error: "ACCOUNT_COUNT_MISMATCH" };
      const decreases: { addr: string; amt: number }[] = [];
      const increases: { addr: string; amt: number }[] = [];
      let incomplete = false;
      tx.accountKeys.forEach((addr, i) => {
        if (preLamports[i] === null || post[i] === null) { incomplete = true; return; }
        const d = post[i]! - preLamports[i]!;
        if (d < 0) decreases.push({ addr, amt: -d });
        if (d > 0) increases.push({ addr, amt: d });
      });
      const movements: Movement[] = [];
      for (const inc of increases) {
        let remaining = inc.amt;
        for (const dec of decreases) {
          if (remaining === 0) break;
          const take = Math.min(remaining, dec.amt);
          if (take > 0) { movements.push({ from: dec.addr, to: inc.addr, amount: take }); dec.amt -= take; remaining -= take; }
        }
        if (remaining > 0) incomplete = true;
      }
      // Any unpaired decrease (fee, rent, burn) is unaccounted outflow.
      for (const dec of decreases) if (dec.amt > 0) {
        movements.push({ from: dec.addr, to: "unaccounted", amount: dec.amt });
        incomplete = true;
      }
      return { ...base, movements, incomplete };
    } catch (e: any) {
      return { ...base, incomplete: true, error: `RPC_ERROR:${e?.message ?? e}` };
    }
  }
}
