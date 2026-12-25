/**
 * The Redis-backed queue, cache and limiter, run only when TEST_REDIS_URL points at
 * a real server (CI provides one).
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type Redis from 'ioredis';
import { loadEnv } from '../src/config/env';
import { connectRedis, queueConnection } from '../src/config/redis';
import { createBullQueue } from '../src/queue/indexQueue';
import { Attempt, IndexError } from '../src/rag/indexer';
import { RedisCache } from '../src/services/cache';

const url = process.env.TEST_REDIS_URL;

describe('Redis', { skip: url ? false : 'set TEST_REDIS_URL to run' }, () => {
  let redis: Redis;
  let jobs: Redis;

  before(async () => {
    const env = loadEnv({
      MONGODB_URI: 'mongodb://unused',
      JWT_ACCESS_SECRET: 'a',
      JWT_REFRESH_SECRET: 'b',
      REDIS_URL: url,
    });
    const client = await connectRedis(env);
    assert.ok(client, 'could not connect');
    redis = client;
    jobs = queueConnection(redis);
  });

  after(async () => {
    await jobs?.quit();
    await redis?.quit();
  });

  /** Enqueue one job and collect its attempts until it succeeds or stops. */
  const runJob = async (fail: (attempt: Attempt) => Error | null, waitMs: number) => {
    const attempts: number[] = [];
    const times: number[] = [];
    const queue = createBullQueue(
      jobs,
      async (_id, attempt) => {
        attempts.push(attempt.number);
        times.push(Date.now());
        const error = fail(attempt);
        if (error) throw error;
      },
      `test-${randomUUID()}`,
      { backoffMs: 200 }
    );
    await queue.enqueue('index-123');
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    await queue.close();
    return { attempts, gaps: times.slice(1).map((t, i) => t - times[i]) };
  };

  it('counts atomically and expires the counter', async () => {
    const cache = new RedisCache(redis);
    const key = `test:${randomUUID()}`;
    const counts = await Promise.all([cache.increment(key, 30), cache.increment(key, 30)]);
    assert.deepEqual(counts.sort(), [1, 2]);
    assert.ok((await redis.ttl(key)) > 0);
    assert.equal(await cache.ping(), true);
  });

  it('retries a temporary failure with growing delays', async () => {
    const result = await runJob(
      (attempt) => (attempt.number < 3 ? new IndexError('temporary', true) : null),
      2000
    );
    assert.deepEqual(result.attempts, [1, 2, 3]);
    assert.ok(result.gaps[1] > result.gaps[0], `gaps: ${result.gaps.join(', ')}`);
  });

  it('stops after the last attempt', async () => {
    const result = await runJob(() => new Error('still broken'), 2000);
    assert.deepEqual(result.attempts, [1, 2, 3]);
  });

  it('never repeats a permanent failure', async () => {
    const result = await runJob(() => new IndexError('not found', false), 1200);
    assert.deepEqual(result.attempts, [1]);
  });
});
