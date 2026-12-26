import type { HydratedDocument, Types } from 'mongoose';
import logger from '../config/logger';
import { JobRun, JobStatus } from '../models/JobRun';
import { RepoIndex } from '../models/RepoIndex';
import { Attempt, IndexError, IndexerDeps, runIndex } from '../rag/indexer';
import { notify } from './notifications';

const LOG_LIMIT = 100;

export const publicJob = (job: HydratedDocument<any>, withLog = false) => {
  const { _id, userId, log, __v, ...rest } = job.toObject();
  return { id: String(_id), ...rest, ...(withLog ? { log } : {}) };
};

export const createJobRun = (
  index: { id: string; userId: Types.ObjectId | string; owner: string; repo: string },
  maxAttempts: number,
  trigger: 'manual' | 'retry' = 'manual'
) =>
  JobRun.create({
    userId: index.userId,
    indexId: index.id,
    repository: `${index.owner}/${index.repo}`,
    maxAttempts,
    trigger,
  });

/** Run one indexing attempt and keep the job's history up to date around it. */
export const runTrackedIndex = async (
  indexId: string,
  attempt: Attempt,
  jobId: string | undefined,
  deps: IndexerDeps
): Promise<void> => {
  const job = jobId ? await JobRun.findById(jobId) : null;
  if (!job) return runIndex(indexId, deps, attempt);
  const userId = String(job.userId);

  const log = async (message: string, level: 'info' | 'warn' | 'error' = 'info') => {
    try {
      await JobRun.updateOne(
        { _id: job._id },
        { $push: { log: { $each: [{ at: new Date(), level, message }], $slice: -LOG_LIMIT } } }
      );
    } catch (error) {
      logger.warn('Could not write to a job log', { error: (error as Error).message });
    }
  };

  const update = async (status: JobStatus, changes: Record<string, unknown> = {}) => {
    const finished = status === 'succeeded' || status === 'failed';
    job.set({
      status,
      ...changes,
      ...(finished
        ? { finishedAt: new Date(), durationMs: Date.now() - (job.startedAt ?? new Date()).getTime() }
        : {}),
    });
    await job.save();
    deps.realtime.toUser(userId, 'job:update', publicJob(job));
  };

  job.startedAt ??= new Date();
  await update('running', { attempts: attempt.number, error: undefined });
  await log(`Attempt ${attempt.number} of ${attempt.max} started`);

  try {
    await runIndex(indexId, { ...deps, log }, attempt);
    const index = await RepoIndex.findById(indexId);
    if (!index) {
      await log('The repository was removed before indexing finished', 'warn');
      return update('failed', { error: 'The repository was removed' });
    }

    await log(`Finished: ${index.fileCount} files, ${index.chunkCount} chunks`);
    await update('succeeded', {
      result: { files: index.fileCount, chunks: index.chunkCount, reusedFiles: index.reusedFiles },
    });
    await notify(
      userId,
      {
        category: 'jobs',
        tone: 'good',
        title: `${job.repository} is ready`,
        body: `${index.fileCount} files indexed.`,
        link: `/dashboard/ask?repo=${indexId}`,
      },
      deps.realtime
    );
  } catch (error) {
    const message = (error as Error).message;
    const retrying = !(error instanceof IndexError && !error.retryable) && attempt.number < attempt.max;
    await log(retrying ? `${message} Trying again.` : message, retrying ? 'warn' : 'error');
    await update(retrying ? 'retrying' : 'failed', { error: message });
    if (!retrying) {
      await notify(
        userId,
        { category: 'jobs', tone: 'bad', title: `Indexing ${job.repository} failed`, body: message, link: '/dashboard/jobs' },
        deps.realtime
      );
    }
    throw error;
  }
};

/** Close the history of jobs that stopped reporting, matching the index clean-up. */
export const failStaleJobs = (olderThanMs: number) =>
  JobRun.updateMany(
    {
      status: { $in: ['queued', 'running', 'retrying'] },
      updatedAt: { $lte: new Date(Date.now() - olderThanMs) },
    },
    { status: 'failed', error: 'Interrupted by a server restart', finishedAt: new Date() }
  );
