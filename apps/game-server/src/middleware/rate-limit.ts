/** In-memory token-bucket rate limiter (per key). Suitable for a single game-server instance. */
export class RateLimiter {
  private buckets = new Map<string, { tokens: number; updated: number }>();

  constructor(
    /** Maximum burst size. */
    private readonly capacity: number,
    /** Tokens refilled per second. */
    private readonly refillPerSecond: number,
  ) {}

  /** Consume `cost` tokens for `key`. Returns false when the key is over its limit. */
  take(key: string, cost = 1, now = Date.now()): boolean {
    let b = this.buckets.get(key);
    if (!b) {
      b = { tokens: this.capacity, updated: now };
      this.buckets.set(key, b);
    }
    const elapsed = (now - b.updated) / 1000;
    b.tokens = Math.min(this.capacity, b.tokens + elapsed * this.refillPerSecond);
    b.updated = now;
    if (b.tokens < cost) return false;
    b.tokens -= cost;
    return true;
  }

  /** Drop idle buckets to bound memory. */
  sweep(now = Date.now()) {
    for (const [k, b] of this.buckets) {
      if (now - b.updated > 10 * 60_000) this.buckets.delete(k);
    }
  }
}

/** Simple per-key cooldown (e.g. quick chat). */
export class Cooldown {
  private last = new Map<string, number>();
  constructor(private readonly ms: number) {}
  ready(key: string, now = Date.now()): boolean {
    const t = this.last.get(key) ?? 0;
    if (now - t < this.ms) return false;
    this.last.set(key, now);
    return true;
  }
  sweep(now = Date.now()) {
    for (const [k, t] of this.last) if (now - t > 10 * 60_000) this.last.delete(k);
  }
}
