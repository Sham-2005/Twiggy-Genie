interface CacheEntry<T> {
  readonly value: T;
  readonly expiresAt: number;
}

/**
 * Short-lived per-user recommendation cache.
 * Keys are strictly partitioned by userId — never shared across users.
 */
export class UserScopedRecommendationCache<T> {
  private readonly store = new Map<string, Map<string, CacheEntry<T>>>();
  private readonly ttlMs: number;

  constructor(ttlSeconds = 300) {
    this.ttlMs = Math.max(1, ttlSeconds) * 1000;
  }

  get(userId: string, key: string, now: number = Date.now()): T | undefined {
    const bucket = this.store.get(userId);
    if (!bucket) return undefined;
    const entry = bucket.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= now) {
      bucket.delete(key);
      if (bucket.size === 0) this.store.delete(userId);
      return undefined;
    }
    return entry.value;
  }

  set(userId: string, key: string, value: T, now: number = Date.now()): void {
    let bucket = this.store.get(userId);
    if (!bucket) {
      bucket = new Map();
      this.store.set(userId, bucket);
    }
    bucket.set(key, { value, expiresAt: now + this.ttlMs });
  }

  invalidateUser(userId: string): void {
    this.store.delete(userId);
  }

  clear(): void {
    this.store.clear();
  }
}
