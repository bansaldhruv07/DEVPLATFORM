import type Redis from 'ioredis';
import logger from '../config/logger';

export interface CacheStore {
  readonly kind: 'redis' | 'memory';
  ping(): Promise<boolean>;
  get<T>(key: string): Promise<T | null>;
  set(key: string, value: unknown, ttlSeconds: number): Promise<void>;
  /**
   * Atomically add one to a counter that expires `ttlSeconds` after it is created.
   * Returns null when the counter cannot be reached, so the caller decides what that means.
   */
  increment(key: string, ttlSeconds: number): Promise<number | null>;
}

/** Redis-backed cache. Failures are logged and swallowed: a cache must never break the app. */
export class RedisCache implements CacheStore {
  readonly kind = 'redis';

  constructor(private readonly redis: Redis) {}

  async ping() {
    try {
      return (await this.redis.ping()) === 'PONG';
    } catch {
      return false;
    }
  }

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

  async increment(key: string, ttlSeconds: number): Promise<number | null> {
    try {
      // SET NX creates the counter with its expiry; INCR then counts. MULTI keeps both together.
      const results = await this.redis.multi().set(key, 0, 'EX', ttlSeconds, 'NX').incr(key).exec();
      const count = results?.[1]?.[1];
      return typeof count === 'number' ? count : null;
    } catch (error) {
      logger.warn('Counter update failed', { key, error: (error as Error).message });
      return null;
    }
  }
}

/** Single-process stand-in, used by tests and by local development without Redis. */
export class MemoryCache implements CacheStore {
  readonly kind = 'memory';
  private readonly entries = new Map<string, { value: string; expiresAt: number }>();

  async ping() {
    return true;
  }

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

  async increment(key: string, ttlSeconds: number): Promise<number | null> {
    const entry = this.read(key);
    const next = Number(entry?.value ?? 0) + 1;
    this.entries.set(key, {
      value: String(next),
      expiresAt: entry?.expiresAt ?? Date.now() + ttlSeconds * 1000,
    });
    return next;
  }
}
