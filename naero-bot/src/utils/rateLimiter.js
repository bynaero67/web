class SlidingRateLimiter {
  constructor() {
    this.buckets = new Map();
  }

  /**
   * Returns { allowed: true } or { allowed: false, retryAfterSeconds: number }.
   */
  consume(key, maxHits, windowMs) {
    const now = Date.now();
    const cutoff = now - windowMs;
    const list = (this.buckets.get(key) || []).filter((ts) => ts > cutoff);

    if (list.length >= maxHits) {
      const oldest = list[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      return { allowed: false, retryAfterSeconds };
    }

    list.push(now);
    this.buckets.set(key, list);

    // Prevent unbounded growth across long 24/7 uptimes
    if (this.buckets.size > 10000) {
      for (const [k, stamps] of this.buckets.entries()) {
        if (stamps.every((ts) => ts <= cutoff)) {
          this.buckets.delete(k);
        }
      }
    }

    return { allowed: true, retryAfterSeconds: 0 };
  }
}

module.exports = new SlidingRateLimiter();
