import { setTimeout as sleep } from 'node:timers/promises';
import { Queue, UnrecoverableError, Worker } from 'bullmq';
import type Redis from 'ioredis';
import logger from '../config/logger';
import { Attempt, IndexError } from '../rag/indexer';

export interface IndexQueue {
  enqueue(indexId: string, jobId?: string): Promise<void>;
  close(): Promise<void>;
}

type Run = (indexId: string, attempt: Attempt, jobId?: string) => Promise<void>;

const NAME = 'repo-index';
const ENQUEUE_TIMEOUT_MS = 5000;
export const MAX_ATTEMPTS = 3;

const isPermanent = (error: unknown) => error instanceof IndexError && !error.retryable;

/**
 * Durable queue: a job survives restarts, is retried with growing delays when the
 * failure looks temporary, and concurrency is capped so that several large
 * repositories cannot starve the API.
 */
export const createBullQueue = (
  redis: Redis,
  run: Run,
  namespace: string,
  { backoffMs = 5000, consume = true }: { backoffMs?: number; consume?: boolean } = {}
): IndexQueue => {
  // Jobs refer to documents in one database. Without a prefix per database, another
  // environment sharing this Redis would take the job and find nothing to index.
  const prefix = `bull:${namespace}`;
  const queue = new Queue(NAME, {
    connection: redis,
    prefix,
    defaultJobOptions: {
      attempts: MAX_ATTEMPTS,
      backoff: { type: 'exponential', delay: backoffMs },
      removeOnComplete: 50,
      removeOnFail: 50,
    },
  });

  // With `consume` off, this process only adds jobs and a separate worker runs them.
  // Workers block on Redis, so they need a connection of their own.
  const workerConnection = consume ? redis.duplicate() : null;
  const worker =
    workerConnection &&
    new Worker<{ indexId: string; jobId?: string }>(
      NAME,
      async (job) => {
        try {
          await run(
            job.data.indexId,
            { number: job.attemptsMade + 1, max: job.opts.attempts ?? 1 },
            job.data.jobId
          );
        } catch (error) {
          if (isPermanent(error)) throw new UnrecoverableError((error as Error).message);
          throw error;
        }
      },
      { connection: workerConnection, prefix, concurrency: 2 }
    );

  worker?.on('failed', (job, error) =>
    logger.error('Index job failed', {
      indexId: job?.data.indexId,
      attempt: job?.attemptsMade,
      error: error.message,
    })
  );

  return {
    enqueue: async (indexId, jobId) => {
      // The queue's connection retries forever, so bound how long a request waits.
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          queue.add('index', { indexId, jobId }),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Queue timed out')), ENQUEUE_TIMEOUT_MS);
          }),
        ]);
      } finally {
        clearTimeout(timer);
      }
    },
    close: async () => {
      await worker?.close();
      await queue.close();
      // BullMQ does not close connections it was handed, so this one is ours to close.
      await workerConnection?.quit().catch(() => workerConnection.disconnect());
    },
  };
};

/** Runs jobs in this process, one at a time, with the same retry rule. Used without Redis. */
export const createInlineQueue = (
  run: Run,
  { retryDelayMs = 5000 }: { retryDelayMs?: number } = {}
): IndexQueue => {
  let chain: Promise<void> = Promise.resolve();

  const attemptAll = async (indexId: string, jobId?: string) => {
    for (let number = 1; number <= MAX_ATTEMPTS; number++) {
      try {
        await run(indexId, { number, max: MAX_ATTEMPTS }, jobId);
        return;
      } catch (error) {
        if (isPermanent(error) || number === MAX_ATTEMPTS) {
          logger.error('Index job failed', { indexId, attempt: number, error: (error as Error).message });
          return;
        }
        await sleep(retryDelayMs * number);
      }
    }
  };

  return {
    enqueue: async (indexId, jobId) => {
      chain = chain.then(() => attemptAll(indexId, jobId));
    },
    close: async () => {
      await chain;
    },
  };
};
