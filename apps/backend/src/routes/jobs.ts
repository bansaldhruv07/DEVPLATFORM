import { Router } from 'express';
import { z } from 'zod';
import type { Deps } from '../deps';
import { AppError, badRequest, notFound } from '../lib/errors';
import { objectId, parse } from '../lib/validate';
import { authenticate, currentUser } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { JobRun } from '../models/JobRun';
import { Notification } from '../models/Notification';
import { MAX_ATTEMPTS } from '../queue/indexQueue';
import { createJobRun, publicJob } from '../services/jobs';
import { publicNotification } from '../services/notifications';
import { percentile } from '../services/stats';
import { loadIndex } from './indexes';

export const jobRoutes = ({ tokens, cache, ai, queue }: Deps) => {
  const router = Router();
  router.use(authenticate(tokens));

  const load = async (jobId: string, userId: string) => {
    const job = await JobRun.findOne({ _id: jobId, userId });
    if (!job) throw notFound('Job not found');
    return job;
  };

  router.get('/', async (req, res) => {
    const { userId } = currentUser(req);
    const jobs = await JobRun.find({ userId }).select('-log').sort({ createdAt: -1 }).limit(50);
    const durations = jobs.flatMap((j) => (j.status === 'succeeded' && j.durationMs ? [j.durationMs] : []));
    res.json({
      success: true,
      data: {
        jobs: jobs.map((j) => publicJob(j)),
        stats: {
          total: jobs.length,
          succeeded: jobs.filter((j) => j.status === 'succeeded').length,
          failed: jobs.filter((j) => j.status === 'failed').length,
          active: jobs.filter((j) => ['queued', 'running', 'retrying'].includes(j.status)).length,
          medianMs: percentile(durations, 50),
        },
      },
    });
  });

  router.get('/:jobId', async (req, res) => {
    const job = await load(objectId(req.params.jobId), currentUser(req).userId);
    res.json({ success: true, data: publicJob(job, true) });
  });

  router.post(
    '/:jobId/retry',
    rateLimit(cache, { name: 'job-retry', limit: 10, windowSeconds: 600 }),
    async (req, res) => {
      const user = currentUser(req);
      const job = await load(objectId(req.params.jobId), user.userId);
      if (job.status !== 'failed') throw badRequest('Only a failed job can be run again');

      const index = await loadIndex(String(job.indexId), user.userId);
      if (['queued', 'fetching', 'embedding'].includes(index.status)) {
        throw new AppError(409, 'This repository is already being indexed', 'busy');
      }
      await ai.consumeQuota(user);
      index.set({ status: 'queued', progress: 0, error: undefined });
      await index.save();

      const next = await createJobRun(index, MAX_ATTEMPTS, 'retry');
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
    const [items, unread] = await Promise.all([
      Notification.find({ userId }).sort({ createdAt: -1 }).limit(30),
      Notification.countDocuments({ userId, readAt: null }),
    ]);
    res.json({ success: true, data: { items: items.map(publicNotification), unread } });
  });

  router.post('/read', async (req, res) => {
    const { userId } = currentUser(req);
    const { id } = parse(z.strictObject({ id: z.string().optional() }), req.body);
    await Notification.updateMany(
      { userId, readAt: null, ...(id ? { _id: objectId(id) } : {}) },
      { readAt: new Date() }
    );
    res.json({ success: true });
  });

  return router;
};
