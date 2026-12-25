import 'dotenv/config'; // Must be first: later imports read process.env when they load.
import { createServer } from 'node:http';
import mongoose from 'mongoose';
import { GeminiProvider, UnconfiguredProvider } from './ai/gemini';
import { AiGateway } from './ai/usage';
import { createApp } from './app';
import { connectDatabase } from './config/database';
import { allowedOrigins, loadEnv } from './config/env';
import logger from './config/logger';
import { connectRedis, hasRedis, queueConnection } from './config/redis';
import { RepoIndex } from './models/RepoIndex';
import { createBullQueue, createInlineQueue } from './queue/indexQueue';
import { runIndex } from './rag/indexer';
import { RetrieverStore } from './rag/store';
import { Realtime, silentRealtime } from './realtime/events';
import { createSocketServer } from './realtime/socket';
import { MemoryCache, RedisCache } from './services/cache';
import { GitHubClient } from './services/github';
import { createTokens } from './services/tokens';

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

  const provider = env.GEMINI_API_KEY
    ? new GeminiProvider({
        apiKey: env.GEMINI_API_KEY,
        models: env.GEMINI_MODELS.split(',').map((m) => m.trim()).filter(Boolean),
        embedModel: env.GEMINI_EMBED_MODEL,
      })
    : new UnconfiguredProvider();

  const github = new GitHubClient(env.GITHUB_TOKEN);
  const ai = new AiGateway(provider, cache, env);
  const tokens = createTokens(env);

  // The socket server needs the HTTP server, which needs the app, so wire it up late.
  let live: Realtime = silentRealtime;
  const realtime: Realtime = {
    toBoard: (...args) => live.toBoard(...args),
    toUser: (...args) => live.toUser(...args),
  };

  const run = (indexId: string) => runIndex(indexId, { env, github, ai, realtime });
  const jobsRedis = redis ? queueConnection(redis) : null;
  let queue;
  if (jobsRedis) {
    queue = createBullQueue(jobsRedis, run, mongoose.connection.name);
  } else {
    queue = createInlineQueue(run);
    // In-memory jobs do not survive a restart; say so instead of showing them as stuck.
    await RepoIndex.updateMany(
      { status: { $in: ['queued', 'fetching', 'embedding'] } },
      { status: 'failed', error: 'Interrupted by a server restart. Index it again.' }
    );
  }

  const app = createApp({
    env,
    cache,
    tokens,
    github,
    ai,
    realtime,
    queue,
    retrievers: new RetrieverStore(),
  });

  const server = createServer(app);
  const sockets = createSocketServer(server, allowedOrigins(env), tokens);
  live = sockets.realtime;

  server.listen(env.PORT, () => logger.info(`API listening on port ${env.PORT}`));

  const shutdown = async (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    // Do not hang forever on a long stream or job.
    setTimeout(() => process.exit(1), 10_000).unref();
    await new Promise((resolve) => sockets.io.close(resolve));
    await queue.close();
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
