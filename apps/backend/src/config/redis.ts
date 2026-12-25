import Redis, { RedisOptions } from 'ioredis';
import type { Env } from './env';
import logger from './logger';

const CONNECT_TIMEOUT_MS = 8000;

export const hasRedis = (env: Env): boolean =>
  !env.DISABLE_REDIS && Boolean(env.REDIS_URL || env.REDIS_HOST);

const watch = (client: Redis) => {
  let reported = false;
  // A lost connection is retried constantly; report it once, not on every attempt.
  client.on('error', (error) => {
    if (!reported) logger.error('Redis error', { error: error.message });
    reported = true;
  });
  client.on('ready', () => {
    reported = false;
  });
  return client;
};

/**
 * Connect for request-time work (cache and counters), or return null if the server
 * cannot be reached. Commands fail quickly, so an outage never hangs a request.
 */
export const connectRedis = async (env: Env): Promise<Redis | null> => {
  const options: RedisOptions = {
    lazyConnect: true,
    connectTimeout: CONNECT_TIMEOUT_MS,
    commandTimeout: 2000,
    maxRetriesPerRequest: 1,
  };
  const client = watch(
    env.REDIS_URL
      ? new Redis(env.REDIS_URL, options)
      : new Redis({
          ...options,
          host: env.REDIS_HOST,
          port: env.REDIS_PORT,
          password: env.REDIS_PASSWORD,
        })
  );

  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      client.connect().then(() => client.ping()),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Timed out')), CONNECT_TIMEOUT_MS);
      }),
    ]);
    logger.info('Redis connected');
    return client;
  } catch {
    client.disconnect();
    return null;
  } finally {
    clearTimeout(timer);
  }
};

/** A second connection for the job queue, whose blocking commands must wait indefinitely. */
export const queueConnection = (client: Redis): Redis =>
  watch(client.duplicate({ lazyConnect: false, commandTimeout: undefined, maxRetriesPerRequest: null }));
