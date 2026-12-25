/**
 * The background worker as its own process:
 *   npm run worker        (start the API with RUN_WORKER=false so only this one takes jobs)
 * Needs Redis: it is how jobs arrive and how progress gets back to the API.
 */
import 'dotenv/config';
import mongoose from 'mongoose';
import { createServices } from './bootstrap';
import { connectDatabase } from './config/database';
import { loadEnv } from './config/env';
import logger from './config/logger';
import { connectRedis, hasRedis, queueConnection } from './config/redis';
import { createBullQueue } from './queue/indexQueue';
import { createRelayPublisher } from './realtime/relay';
import { RedisCache } from './services/cache';
import { runTrackedIndex } from './services/jobs';

const main = async () => {
  const env = loadEnv();
  const redis = hasRedis(env) ? await connectRedis(env) : null;
  if (!redis) throw new Error('The worker needs a reachable Redis (REDIS_URL)');
  await connectDatabase(env.MONGODB_URI, env.DB_NAME);

  const database = mongoose.connection.name;
  const { ai, github, githubFor } = createServices(env, new RedisCache(redis));
  const realtime = createRelayPublisher(redis, database);
  const jobs = queueConnection(redis);
  const queue = createBullQueue(
    jobs,
    (indexId, attempt, jobId) =>
      runTrackedIndex(indexId, attempt, jobId, { env, ai, github, githubFor, realtime }),
    database
  );
  logger.info('Worker ready', { database });

  const shutdown = async (signal: string) => {
    logger.info(`${signal} received, finishing current jobs`);
    setTimeout(() => process.exit(1), 30_000).unref();
    await queue.close();
    await jobs.quit();
    await redis.quit();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
};

main().catch((error: Error) => {
  logger.error('Worker failed to start', { error: error.message });
  process.exit(1);
});
