import { Queue, Worker } from 'bullmq';
import type Redis from 'ioredis';
import logger from '../config/logger';

export interface IndexQueue {
  enqueue(indexId: string): Promise<void>;
  close(): Promise<void>;
}

type Run = (indexId: string) => Promise<void>;

const NAME = 'repo-index';
const ENQUEUE_TIMEOUT_MS = 5000;

/**
 * Durable queue: a job survives restarts, is retried if the process dies mid-way,
 * and concurrency is capped so several large repositories cannot starve the API.
 */
export const createBullQueue = (redis: Redis, run: Run, namespace: string): IndexQueue => {
  // Jobs refer to documents in one database. Without a prefix per database, another
  // environment sharing this Redis would take the job and find nothing to index.
  const prefix = `bull:${namespace}`;
  const queue = new Queue(NAME, {
    connection: redis,
    prefix,
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: 50,
      removeOnFail: 50,
    },
  });

  const worker = new Worker<{ indexId: string }>(NAME, (job) => run(job.data.indexId), {
    // Workers block on Redis, so they need a connection of their own.
    connection: redis.duplicate(),
    prefix,
    concurrency: 2,
  });

  worker.on('failed', (job, error) =>
    logger.error('Index job failed', { indexId: job?.data.indexId, error: error.message })
  );

  return {
    enqueue: async (indexId) => {
      // The queue's connection retries forever, so bound how long a request waits.
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          queue.add('index', { indexId }),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Queue timed out')), ENQUEUE_TIMEOUT_MS);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    },
    close: async () => {
      await worker.close();
      await queue.close();
    },
  };
};

/** Runs jobs in this process, one at a time. Used when Redis is not available. */
export const createInlineQueue = (run: Run): IndexQueue => {
  let chain: Promise<void> = Promise.resolve();

  return {
    enqueue: async (indexId) => {
      chain = chain
        .then(() => run(indexId))
        .catch((error: Error) => {
          logger.error('Index job failed', { indexId, error: error.message });
        });
    },
    close: async () => {
      await chain;
    },
  };
};
