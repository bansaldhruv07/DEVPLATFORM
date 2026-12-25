/**
 * The Redis-backed queue and cache, run only when TEST_REDIS_URL points at a real
 * server (CI provides one).
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { loadEnv } from '../src/config/env';
import { connectRedis, queueConnection } from '../src/config/redis';
import { createBullQueue } from '../src/queue/indexQueue';
import { RedisCache } from '../src/services/cache';

const url = process.env.TEST_REDIS_URL;

describe('Redis', { skip: url ? false : 'set TEST_REDIS_URL to run' }, () => {
  const env = () =>
    loadEnv({ MONGODB_URI: 'mongodb://unused', JWT_ACCESS_SECRET: 'a', JWT_REFRESH_SECRET: 'b', REDIS_URL: url });

  it('counts atomically and delivers queued jobs', async () => {
    const redis = await connectRedis(env());
    assert.ok(redis, 'could not connect');

    const cache = new RedisCache(redis);
    const key = `test:${randomUUID()}`;
    const counts = await Promise.all([cache.increment(key, 30), cache.increment(key, 30)]);
    assert.deepEqual(counts.sort(), [1, 2]);

    const jobs = queueConnection(redis);
    let deliver: (id: string) => void;
    const delivered = new Promise<string>((resolve) => (deliver = resolve));
    const queue = createBullQueue(jobs, async (id) => deliver(id), `test-${randomUUID()}`);

    await queue.enqueue('index-123');
    assert.equal(await delivered, 'index-123');

    await queue.close();
    await jobs.quit();
    await redis.quit();
  });
});
