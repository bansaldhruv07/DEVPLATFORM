import type Redis from 'ioredis';
import logger from '../config/logger';

export interface CacheStore {
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  /** Atomically add one to a counter that expires `ttlSeconds` after it is created. */
  increment(key: string, ttlSeconds: number): Promise<number>;
}

/** Redis-backed cache. Failures are logged and swallowed: a cache must never break the app. */
export class RedisCache implements CacheStore {
  constructor(private readonly redis: Redis) {}

  async get<T>(key: string): Promise<T | null> {
    try {
      const raw = await this.redis.get(key);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch (error) {
      logger.warn('Cache read failed', { key, error: (error as Error).message });
      return null;
    }
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    try {
      await this.redis.setex(key, ttlSeconds, JSON.stringify(value));
    } catch (error) {
      logger.warn('Cache write failed', { key, error: (error as Error).message });
    }
  }

  async increment(key: string, ttlSeconds: number): Promise<number> {
    try {
      // SET NX creates the counter with its expiry; INCR then counts. MULTI keeps both together.
      const results = await this.redis.multi().set(key, 0, 'EX', ttlSeconds, 'NX').incr(key).exec();
      return Number(results?.[1]?.[1] ?? 0);
    } catch (error) {
      logger.warn('Counter update failed', { key, error: (error as Error).message });
      return 0; // Fail open: a Redis outage should not lock everyone out.
    }
  }
}

/** Single-process stand-in, used by tests and by local development without Redis. */
export class MemoryCache implements CacheStore {
  private readonly entries = new Map<string, { value: string; expiresAt: number }>();

  private read(key: string) {
    const entry = this.entries.get(key);
    if (entry && entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry;
  }

  async get<T>(key: string): Promise<T | null> {
    const entry = this.read(key);
    return entry ? (JSON.parse(entry.value) as T) : null;
  }

  async set(key: string, value: unknown, ttlSeconds: number): Promise<void> {
    this.entries.set(key, {
      value: JSON.stringify(value),
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  async increment(key: string, ttlSeconds: number): Promise<number> {
    const entry = this.read(key);
    const next = Number(entry?.value ?? 0) + 1;
    this.entries.set(key, {
      value: String(next),
      expiresAt: entry?.expiresAt ?? Date.now() + ttlSeconds * 1000,
    });
    return next;
  }
}
