import 'dotenv/config'; // Must be first: later imports read process.env when they load.
import { createServer } from 'node:http';
import mongoose from 'mongoose';
import { GeminiProvider, UnconfiguredProvider } from './ai/gemini';
import { AiGateway } from './ai/usage';
import { createApp } from './app';
import { connectDatabase } from './config/database';
import { allowedOrigins, githubSignInEnabled, loadEnv } from './config/env';
import logger from './config/logger';
import { connectRedis, hasRedis, queueConnection } from './config/redis';
import { createBullQueue, createInlineQueue } from './queue/indexQueue';
import { Attempt, failStaleIndexes, runIndex } from './rag/indexer';
import { RetrieverStore } from './rag/store';
import { Realtime, silentRealtime } from './realtime/events';
import { createSocketServer } from './realtime/socket';
import { MemoryCache, RedisCache } from './services/cache';
import { GitHubClient } from './services/github';
import { createVault } from './services/crypto';
import { createGitHubAccess } from './services/githubAccess';
import { createGitHubOAuth } from './services/githubOAuth';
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

  const provider = env.GEMINI_API_KEY
    ? new GeminiProvider({
        apiKey: env.GEMINI_API_KEY,
        models: env.GEMINI_MODELS.split(',').map((m) => m.trim()).filter(Boolean),
        embedModel: env.GEMINI_EMBED_MODEL,
      })
    : new UnconfiguredProvider();

  const github = new GitHubClient(env.GITHUB_TOKEN);
  const oauth = githubSignInEnabled(env)
    ? createGitHubOAuth(env.GITHUB_CLIENT_ID!, env.GITHUB_CLIENT_SECRET!)
    : undefined;
  const githubFor = createGitHubAccess(
    github,
    oauth ?? null,
    env.TOKEN_ENCRYPTION_KEY ? createVault(env.TOKEN_ENCRYPTION_KEY) : null
  );
  const ai = new AiGateway(provider, cache, env);
  const tokens = createTokens(env);

  // The socket server needs the HTTP server, which needs the app, so wire it up late.
  let live: Realtime = silentRealtime;
  const realtime: Realtime = {
    toBoard: (...args) => live.toBoard(...args),
    toUser: (...args) => live.toUser(...args),
    disconnectUser: (userId) => live.disconnectUser(userId),
    removeFromBoard: (boardId, userId) => live.removeFromBoard(boardId, userId),
    closeBoard: (boardId) => live.closeBoard(boardId),
  };

  const run = (indexId: string, attempt: Attempt) =>
    runIndex(indexId, { env, github, githubFor, ai, realtime }, attempt);
  const jobsRedis = redis ? queueConnection(redis) : null;
  let queue;
  if (jobsRedis) {
    queue = createBullQueue(jobsRedis, run, mongoose.connection.name);
    // Redis keeps jobs across restarts. Only ones long silent are treated as lost.
    await failStaleIndexes(STALE_AFTER_MS);
  } else {
    queue = createInlineQueue(run);
    // In-memory jobs never survive a restart.
    await failStaleIndexes(0);
  }

  logger.info('Configuration', {
    environment: env.NODE_ENV,
    jobsAndLimits: redis ? 'redis' : 'memory',
    ai: Boolean(env.GEMINI_API_KEY),
    githubToken: Boolean(env.GITHUB_TOKEN),
    githubSignIn: Boolean(oauth),
    allowedOrigins: allowedOrigins(env).length,
  });

  const app = createApp({
    env,
    cache,
    tokens,
    github,
    githubFor,
    oauth,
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
