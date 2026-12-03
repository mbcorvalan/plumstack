/**
 * Fixed-window rate limiter kept in memory: at most `limit` requests per key per window.
 *
 * In memory means per API process: with several API instances, each counts on its own.
 * That is fine for one server; for more, move the counters to a shared store (e.g. Redis).
 */
export class RateLimiter {
  private readonly windows = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  /** Counts one request for `key`. Returns how long to wait when over the limit. */
  take(key: string): { ok: true } | { ok: false; retryAfterSeconds: number } {
    const now = this.now();
    if (this.windows.size > 10_000) this.removeExpired(now); // keep memory bounded

    const window = this.windows.get(key);
    if (!window || window.resetAt <= now) {
      this.windows.set(key, { count: 1, resetAt: now + this.windowMs });
      return { ok: true };
    }
    if (window.count < this.limit) {
      window.count++;
      return { ok: true };
    }
    return { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((window.resetAt - now) / 1000)) };
  }

  private removeExpired(now: number): void {
    for (const [key, window] of this.windows) {
      if (window.resetAt <= now) this.windows.delete(key);
    }
  }
}

/**
 * Who is calling, for rate limiting. Browsers reach the API through the Next.js proxy,
 * so the client is the last address in X-Forwarded-For (added by the proxy, or by the
 * load balancer in front of it); without that header, the connection's address.
 *
 * X-Forwarded-For can be set by clients, so only trust it because the API is not reachable
 * directly (it listens on 127.0.0.1 or a private network; see docs/deploy.md).
 */
export function clientKeyOf(forwardedFor: string | undefined, remoteAddress: string | undefined): string {
  const last = forwardedFor?.split(",").at(-1)?.trim();
  return last || remoteAddress || "unknown";
}
