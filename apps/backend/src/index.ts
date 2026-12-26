import 'dotenv/config'; // Must be first: later imports read process.env when they load.
import { createServer } from 'node:http';
import mongoose from 'mongoose';
import { createApp } from './app';
import { connectDatabase } from './config/database';
import { createServices } from './bootstrap';
import { allowedOrigins, loadEnv } from './config/env';
import logger from './config/logger';
import { connectRedis, hasRedis, queueConnection } from './config/redis';
import { createBullQueue, createInlineQueue } from './queue/indexQueue';
import { Attempt, failStaleIndexes } from './rag/indexer';
import { subscribeRelay } from './realtime/relay';
import { failStaleJobs, runTrackedIndex } from './services/jobs';
import { RetrieverStore } from './rag/store';
import { Realtime, silentRealtime } from './realtime/events';
import { createSocketServer } from './realtime/socket';
import { MemoryCache, RedisCache } from './services/cache';
import { createMailer } from './services/mailer';
import { createTokens } from './services/tokens';

const STALE_AFTER_MS = 30 * 60 * 1000;

const main = async () => {
  const env = loadEnv();
  await connectDatabase(env.MONGODB_URI, env.DB_NAME);

  const redis = hasRedis(env) ? await connectRedis(env) : null;
  if (!redis) {
    if (hasRedis(env) && env.NODE_ENV === 'production') {
      throw new Error('Redis is configured but cannot be reached');
    }
    logger.warn(
      `Redis is ${hasRedis(env) ? 'unreachable' : 'not configured'}: using an in-memory cache and job queue`
    );
  }
  const cache = redis ? new RedisCache(redis) : new MemoryCache();

  const { ai, github, githubFor, oauth } = createServices(env, cache);
  const tokens = createTokens(env);
  const mailer = createMailer(env);

  // The socket server needs the HTTP server, which needs the app, so wire it up late.
  let live: Realtime = silentRealtime;
  const realtime: Realtime = {
    toBoard: (...args) => live.toBoard(...args),
    toUser: (...args) => live.toUser(...args),
    disconnectUser: (userId) => live.disconnectUser(userId),
    removeFromBoard: (boardId, userId) => live.removeFromBoard(boardId, userId),
    closeBoard: (boardId) => live.closeBoard(boardId),
  };

  if (!env.RUN_WORKER && !redis) throw new Error('RUN_WORKER=false needs Redis');
  const run = (indexId: string, attempt: Attempt, jobId?: string) =>
    runTrackedIndex(indexId, attempt, jobId, { env, github, githubFor, ai, realtime });
  const jobsRedis = redis ? queueConnection(redis) : null;
  let queue;
  if (jobsRedis) {
    queue = createBullQueue(jobsRedis, run, mongoose.connection.name, { consume: env.RUN_WORKER });
    // Redis keeps jobs across restarts. Only ones long silent are treated as lost.
    await Promise.all([failStaleIndexes(STALE_AFTER_MS), failStaleJobs(STALE_AFTER_MS)]);
  } else {
    queue = createInlineQueue(run);
    // In-memory jobs never survive a restart.
    await Promise.all([failStaleIndexes(0), failStaleJobs(0)]);
  }

  logger.info('Configuration', {
    environment: env.NODE_ENV,
    jobsAndLimits: redis ? 'redis' : 'memory',
    ai: Boolean(env.GEMINI_API_KEY),
    githubToken: Boolean(env.GITHUB_TOKEN),
    githubSignIn: Boolean(oauth),
    email: env.RESEND_API_KEY ? 'resend' : mailer ? 'printed to this log' : 'off',
    worker: env.RUN_WORKER ? 'in this process' : 'separate',
    allowedOrigins: allowedOrigins(env).length,
  });

  const app = createApp({
    env,
    cache,
    tokens,
    github,
    githubFor,
    oauth,
    mailer,
    ai,
    realtime,
    queue,
    retrievers: new RetrieverStore(),
  });

  const server = createServer(app);
  const sockets = createSocketServer(server, allowedOrigins(env), tokens);
  live = sockets.realtime;

  // Events published by a separate worker process are delivered to the sockets here.
  const subscriber = redis?.duplicate({ lazyConnect: false, commandTimeout: undefined, maxRetriesPerRequest: null });
  if (subscriber) {
    subscriber.on('error', (error) => logger.warn('Relay connection error', { error: error.message }));
    await subscribeRelay(subscriber, mongoose.connection.name, sockets.realtime);
  }

  server.listen(env.PORT, () => logger.info(`API listening on port ${env.PORT}`));

  const shutdown = async (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    // Do not hang forever on a long stream or job.
    setTimeout(() => process.exit(1), 10_000).unref();
    await new Promise((resolve) => sockets.io.close(resolve));
    await queue.close();
    subscriber?.disconnect();
    await jobsRedis?.quit();
    await redis?.quit();
    await mongoose.disconnect();
    process.exit(0);
  };

  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));
};

main().catch((error: Error) => {
  logger.error('Failed to start', { error: error.message });
  process.exit(1);
});
