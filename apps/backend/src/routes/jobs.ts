import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import type { Deps } from '../deps';
import { AppError, badRequest, notFound } from '../lib/errors';
import { NEWEST_FIRST, olderThan, pageFields, toPage } from '../lib/pagination';
import { objectId, parse } from '../lib/validate';
import { authenticate, currentUser } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { JOB_STATUSES, JobRun, JobStatus } from '../models/JobRun';
import { Notification } from '../models/Notification';
import { MAX_ATTEMPTS } from '../queue/indexQueue';
import { BUSY_STATUSES, claimIndex } from '../services/indexClaim';
import { createJobRun, publicJob } from '../services/jobs';
import { publicNotification } from '../services/notifications';
import { percentile } from '../services/stats';
import { RepoIndex } from '../models/RepoIndex';
import { publicIndex } from '../rag/indexer';
import { loadIndex } from './indexes';

const listQuery = z.object({ ...pageFields(50), status: z.enum(JOB_STATUSES).optional() });
const ID = z.string().regex(/^[a-f0-9]{24}$/i, 'Not a valid id');

/** Totals over every job kept, not only the ones on this page. */
const jobStats = async (userId: string) => {
  const [counts, recent] = await Promise.all([
    JobRun.aggregate<{ _id: string; count: number }>([
      { $match: { userId: new Types.ObjectId(userId) } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    JobRun.find({ userId, status: 'succeeded', durationMs: { $gt: 0 } })
      .select('durationMs')
      .sort(NEWEST_FIRST)
      .limit(50)
      .lean(),
  ]);
  const of = (...statuses: string[]) =>
    counts.filter((c) => statuses.includes(c._id)).reduce((sum, c) => sum + c.count, 0);
  return {
    total: of(...JOB_STATUSES),
    succeeded: of('succeeded'),
    failed: of('failed'),
    active: of('queued', 'running', 'retrying'),
    cancelled: of('cancelled'),
    medianMs: percentile(recent.map((j) => j.durationMs!), 50),
  };
};

/** The newest run of each repository on a page: only that one can be run again. */
const latestRuns = async (userId: string, indexIds: Types.ObjectId[]) => {
  const newest = await JobRun.aggregate<{ jobId: Types.ObjectId }>([
    { $match: { userId: new Types.ObjectId(userId), indexId: { $in: indexIds } } },
    { $sort: NEWEST_FIRST },
    { $group: { _id: '$indexId', jobId: { $first: '$_id' } } },
  ]);
  return new Set(newest.map((n) => String(n.jobId)));
};

const UNFINISHED: JobStatus[] = ['queued', 'running', 'retrying'];

export const jobRoutes = ({ tokens, cache, ai, queue, realtime }: Deps) => {
  const router = Router();
  router.use(authenticate(tokens));

  const load = async (jobId: string, userId: string) => {
    const job = await JobRun.findOne({ _id: jobId, userId });
    if (!job) throw notFound('Job not found');
    return job;
  };

  router.get('/', async (req, res) => {
    const { userId } = currentUser(req);
    const { limit, cursor, status } = parse(listQuery, req.query);
    const [rows, stats] = await Promise.all([
      JobRun.find({ userId, ...(status ? { status } : {}), ...olderThan(cursor) })
        .select('-log')
        .sort(NEWEST_FIRST)
        .limit(limit + 1),
      jobStats(userId),
    ]);
    const { items, nextCursor } = toPage(rows, limit);
    const latest = await latestRuns(userId, items.map((j) => j.indexId));
    res.json({
      success: true,
      data: { jobs: items.map((j) => ({ ...publicJob(j), latest: latest.has(j.id) })), stats },
      meta: { nextCursor },
    });
  });

  router.get('/:jobId', async (req, res) => {
    const job = await load(objectId(req.params.jobId), currentUser(req).userId);
    res.json({ success: true, data: publicJob(job, true) });
  });

  router.post('/:jobId/cancel', async (req, res) => {
    const { userId } = currentUser(req);
    const job = await load(objectId(req.params.jobId), userId);
    if (!UNFINISHED.includes(job.status)) throw badRequest('That job has already finished');

    const index = await loadIndex(String(job.indexId), userId);
    // A repository indexed before stays usable with what it already has.
    const usable = index.chunkCount > 0 && Boolean(index.commitSha);
    const stopped = await RepoIndex.findOneAndUpdate(
      { _id: index._id, writing: { $ne: true }, status: { $in: BUSY_STATUSES } },
      {
        $inc: { generation: 1 },
        $set: usable
          ? { status: 'ready', progress: 100, waiting: false }
          : { status: 'failed', progress: 0, waiting: false, error: 'Indexing was cancelled.' },
        ...(usable ? { $unset: { error: 1 } } : {}),
      },
      { returnDocument: 'after' }
    );
    if (!stopped && BUSY_STATUSES.includes(index.status)) {
      throw new AppError(409, 'It is saving its results and can no longer be cancelled', 'too_late');
    }

    const finishedAt = new Date();
    await JobRun.updateOne(
      { _id: job._id, status: { $in: UNFINISHED } },
      {
        status: 'cancelled',
        finishedAt,
        durationMs: finishedAt.getTime() - (job.startedAt ?? finishedAt).getTime(),
        $unset: { error: 1 },
        $push: { log: { at: finishedAt, level: 'warn', message: 'Cancelled by you' } },
      }
    );
    const cancelled = publicJob(await load(job.id, userId));
    realtime.toUser(userId, 'job:update', cancelled);
    if (stopped) realtime.toUser(userId, 'index:progress', publicIndex(stopped));
    res.json({ success: true, data: cancelled });
  });

  router.post(
    '/:jobId/retry',
    rateLimit(cache, { name: 'job-retry', limit: 10, windowSeconds: 600 }),
    async (req, res) => {
      const user = currentUser(req);
      const job = await load(objectId(req.params.jobId), user.userId);
      if (job.status !== 'failed' && job.status !== 'cancelled') {
        throw badRequest('Only a failed or cancelled job can be run again');
      }

      const found = await loadIndex(String(job.indexId), user.userId);
      const busy = new AppError(409, 'This repository is already being indexed', 'busy');
      if (BUSY_STATUSES.includes(found.status)) throw busy;
      await ai.consumeQuota(user);
      const index = await claimIndex(found._id);
      if (!index) throw busy;

      const next = await createJobRun(index, MAX_ATTEMPTS, 'retry');
      realtime.toUser(user.userId, 'job:update', publicJob(next));
      try {
        await queue.enqueue(index.id, next.id);
      } catch {
        await next.set({ status: 'failed', error: 'The job queue is unavailable', finishedAt: new Date() }).save();
        index.set({ status: 'failed', error: 'The job queue is unavailable.' });
        await index.save();
        throw new AppError(503, 'The job queue is unavailable. Please try again.', 'queue_down');
      }
      res.status(202).json({ success: true, data: publicJob(next) });
    }
  );

  return router;
};

export const notificationRoutes = ({ tokens }: Deps) => {
  const router = Router();
  router.use(authenticate(tokens));

  router.get('/', async (req, res) => {
    const { userId } = currentUser(req);
    const { limit, cursor } = parse(z.object(pageFields(30)), req.query);
    const [rows, unread] = await Promise.all([
      Notification.find({ userId, ...olderThan(cursor) }).sort(NEWEST_FIRST).limit(limit + 1),
      Notification.countDocuments({ userId, readAt: null }),
    ]);
    const { items, nextCursor } = toPage(rows, limit);
    res.json({
      success: true,
      data: { items: items.map(publicNotification), unread },
      meta: { nextCursor },
    });
  });

  router.post('/read', async (req, res) => {
    const { userId } = currentUser(req);
    // Leaving the id out means "all of them"; an empty or malformed one is a mistake.
    const { id } = parse(z.strictObject({ id: ID.optional() }), req.body);
    await Notification.updateMany(
      { userId, readAt: null, ...(id ? { _id: id } : {}) },
      { readAt: new Date() }
    );
    res.json({ success: true });
  });

  return router;
};
