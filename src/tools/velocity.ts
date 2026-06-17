/**
 * VelocityLedger enforces *cumulative* spend limits over a rolling time window,
 * not just per-transaction caps. A per-tx limit alone is trivially bypassed by
 * many sub-limit transfers; a real firewall needs rate limiting. Keyed by
 * policy owner. In-memory by default; a production deployment should back this
 * with a persistent store (and ultimately an on-chain accumulator).
 */
interface Spend {
  usd: number;
  at: number; // unix seconds
}

export class VelocityLedger {
  private spends = new Map<string, Spend[]>();

  private prune(key: string, windowSeconds: number, now: number): Spend[] {
    const cutoff = now - windowSeconds;
    const kept = (this.spends.get(key) ?? []).filter((s) => s.at >= cutoff);
    this.spends.set(key, kept);
    return kept;
  }

  /** Total USD spent by `key` within the trailing window. */
  spentInWindow(key: string, windowSeconds: number, now = Math.floor(Date.now() / 1000)): number {
    return this.prune(key.toLowerCase(), windowSeconds, now).reduce((sum, s) => sum + s.usd, 0);
  }

  /** Would adding `usd` keep `key` within `capUsd` over the window? */
  wouldExceed(key: string, usd: number, capUsd: number, windowSeconds: number, now = Math.floor(Date.now() / 1000)): boolean {
    return this.spentInWindow(key, windowSeconds, now) + usd > capUsd;
  }

  /** Record a settled spend against the window. */
  record(key: string, usd: number, now = Math.floor(Date.now() / 1000)): void {
    const k = key.toLowerCase();
    const list = this.spends.get(k) ?? [];
    list.push({ usd, at: now });
    this.spends.set(k, list);
  }
}

/** Process-wide velocity ledger shared across firewall checks. */
export const velocityLedger = new VelocityLedger();
