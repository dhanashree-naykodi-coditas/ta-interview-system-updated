/**
 * Fixed-window counter used for the per-user limits (docs/security-design.md SC-7). State is in
 * memory: the system runs one API process at this scale (20 users), so a limit is per process.
 * If the API is ever scaled out, move the counters into the database; the interface stays.
 */
export class RateWindow {
  private readonly windows = new Map<string, { resetAt: number; count: number }>();

  constructor(private readonly now: () => number = Date.now) {}

  hit(
    key: string,
    max: number,
    windowMs: number,
  ): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
    const nowMs = this.now();
    if (this.windows.size > 5_000) this.prune(nowMs);
    let entry = this.windows.get(key);
    if (!entry || entry.resetAt <= nowMs) {
      entry = { resetAt: nowMs + windowMs, count: 0 };
      this.windows.set(key, entry);
    }
    entry.count += 1;
    if (entry.count <= max) return { allowed: true };
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((entry.resetAt - nowMs) / 1000)),
    };
  }

  private prune(nowMs: number): void {
    for (const [key, entry] of this.windows) {
      if (entry.resetAt <= nowMs) this.windows.delete(key);
    }
  }
}
