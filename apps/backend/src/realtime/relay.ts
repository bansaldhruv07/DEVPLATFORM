import type Redis from 'ioredis';
import logger from '../config/logger';
import { Realtime, silentRealtime } from './events';

/**
 * A worker process has no sockets. It publishes events to Redis, and the API, which
 * holds the connections, delivers them.
 */
const channel = (namespace: string) => `devplatform:${namespace}:realtime`;

export const createRelayPublisher = (redis: Redis, namespace: string): Realtime => ({
  ...silentRealtime,
  toUser: (userId, event, payload) => {
    redis
      .publish(channel(namespace), JSON.stringify({ userId, event, payload }))
      .catch((error: Error) => logger.warn('Could not relay an event', { event, error: error.message }));
  },
});

/** `subscriber` must be a connection of its own: a subscribed connection can do nothing else. */
export const subscribeRelay = async (subscriber: Redis, namespace: string, deliver: Realtime) => {
  subscriber.on('message', (_channel, raw) => {
    try {
      const { userId, event, payload } = JSON.parse(raw) as { userId: string; event: string; payload: unknown };
      deliver.toUser(userId, event, payload);
    } catch (error) {
      logger.warn('Ignored a malformed relay message', { error: (error as Error).message });
    }
  });
  await subscriber.subscribe(channel(namespace));
};
