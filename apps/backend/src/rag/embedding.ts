import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { QuotaError } from '../lib/errors';

const BATCH = 25;
const DEFAULT_WAIT_MS = 30_000;

/** Identifies an embedding input, so that identical code is never embedded twice. */
export const embeddingHash = (model: string, text: string) =>
  createHash('sha256').update(model).update('\0').update(text).digest('hex');

interface Options {
  embed: (batch: string[]) => Promise<number[][]>;
  texts: string[];
  /** How many per-minute quota windows we are willing to sit through. */
  maxWaits?: number;
  wait?: (ms: number) => Promise<unknown>;
  onProgress?: (done: number) => Promise<unknown> | void;
}

/**
 * Embed many texts within a rate limit. Short quota windows are waited out; a daily
 * limit or any other failure stops early and returns what was finished.
 */
export const embedAll = async ({ embed, texts, maxWaits = 10, wait = sleep, onProgress }: Options) => {
  const vectors: number[][] = [];
  let waits = 0;
  let failure: Error | undefined;

  while (vectors.length < texts.length) {
    try {
      vectors.push(...(await embed(texts.slice(vectors.length, vectors.length + BATCH))));
      await onProgress?.(vectors.length);
    } catch (error) {
      if (error instanceof QuotaError && !error.daily && waits < maxWaits) {
        waits++;
        await wait((error.retryAfterMs ?? DEFAULT_WAIT_MS) + 1000);
        continue;
      }
      failure = error as Error;
      break;
    }
  }

  return { vectors, failure };
};
