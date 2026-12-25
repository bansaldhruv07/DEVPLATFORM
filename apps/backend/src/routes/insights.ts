import { Router } from 'express';
import type { Deps } from '../deps';
import { authenticate, currentUser } from '../middleware/auth';
import { AiUsage } from '../models/AiUsage';
import { Board } from '../models/Board';
import { RepoIndex } from '../models/RepoIndex';
import { Review } from '../models/Review';
import { Task, TASK_ORIGINS, TASK_PRIORITIES, TASK_STATUSES } from '../models/Task';
import { average, countBy, dailySeries, percentile } from '../services/stats';

const DAYS = 14;

export const insightRoutes = ({ tokens, env }: Deps) => {
  const router = Router();

  router.get('/insights', authenticate(tokens), async (req, res) => {
    const { userId, isDemo } = currentUser(req);
    const since = new Date(Date.now() - (DAYS - 1) * 86_400_000);
    since.setUTCHours(0, 0, 0, 0);

    const boards = await Board.find({ memberIds: userId }).select('_id');
    const [tasks, calls, repositories, reviews] = await Promise.all([
      Task.find({ boardId: { $in: boards.map((b) => b._id) } })
        .select('title status priority origin createdAt completedAt updatedAt')
        .lean(),
      AiUsage.find({ userId, createdAt: { $gte: since } }).lean(),
      RepoIndex.countDocuments({ userId, status: 'ready' }),
      Review.countDocuments({ userId }),
    ]);

    const done = tasks.filter((t) => t.status === 'done');
    const cycleHours = done.flatMap((t) =>
      t.completedAt ? [(t.completedAt.getTime() - t.createdAt.getTime()) / 3_600_000] : []
    );

    // Indexing is a background job, so it would distort request latency figures.
    const requests = calls.filter((c) => c.feature !== 'index');
    const latencies = requests.filter((c) => c.ok).map((c) => c.latencyMs);
    const tokensOf = (c: (typeof calls)[number]) => c.inputTokens + c.outputTokens;

    res.json({
      success: true,
      data: {
        days: DAYS,
        workspace: { boards: boards.length, repositories, reviews },
        tasks: {
          total: tasks.length,
          completionRate: tasks.length ? done.length / tasks.length : 0,
          medianCycleHours: percentile(cycleHours, 50),
          byStatus: countBy(tasks, TASK_STATUSES, (t) => t.status),
          byPriority: countBy(tasks, TASK_PRIORITIES, (t) => t.priority),
          byOrigin: countBy(tasks, TASK_ORIGINS, (t) => t.origin),
          daily: dailySeries(DAYS, {
            created: tasks.map((t) => ({ at: t.createdAt, value: 1 })),
            completed: done.flatMap((t) => (t.completedAt ? [{ at: t.completedAt, value: 1 }] : [])),
          }),
          recent: [...tasks]
            .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
            .slice(0, 6)
            .map((t) => ({ id: String(t._id), title: t.title, status: t.status, updatedAt: t.updatedAt })),
        },
        ai: {
          calls: requests.length,
          errorRate: requests.length ? requests.filter((c) => !c.ok).length / requests.length : 0,
          inputTokens: requests.reduce((sum, c) => sum + c.inputTokens, 0),
          outputTokens: requests.reduce((sum, c) => sum + c.outputTokens, 0),
          p50Ms: percentile(latencies, 50),
          p95Ms: percentile(latencies, 95),
          dailyLimit: isDemo ? env.AI_DEMO_DAILY_LIMIT : env.AI_DAILY_LIMIT,
          daily: dailySeries(DAYS, {
            calls: requests.map((c) => ({ at: c.createdAt, value: 1 })),
            tokens: requests.map((c) => ({ at: c.createdAt, value: tokensOf(c) })),
          }),
          byFeature: [...new Set(requests.map((c) => c.feature))]
            .map((feature) => {
              const rows = requests.filter((c) => c.feature === feature);
              return {
                feature,
                calls: rows.length,
                tokens: rows.reduce((sum, c) => sum + tokensOf(c), 0),
                averageMs: average(rows.filter((c) => c.ok).map((c) => c.latencyMs)),
                failures: rows.filter((c) => !c.ok).length,
              };
            })
            .sort((a, b) => b.calls - a.calls),
        },
      },
    });
  });

  return router;
};
