import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { debugSystem, explainSystem, plannerSystem } from '../ai/prompts';
import type { Deps } from '../deps';
import { streamEvents } from '../lib/sse';
import { objectId, parse } from '../lib/validate';
import { authenticate, currentUser } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { TASK_PRIORITIES } from '../models/Task';
import { formatSources } from '../rag/retriever';
import { assertStillReadable } from '../services/indexAccess';
import { loadIndex, searchIndex } from './indexes';

const language = z.string().trim().max(30).default('code');
const code = z.string().min(1, 'Paste some code').max(20_000, 'Keep it under 20,000 characters');

const explainSchema = z.object({ code, language });
const debugSchema = z.object({ code, language, error: z.string().trim().min(1, 'Paste the error message').max(5000) });

const planRequest = z.object({
  goal: z.string().trim().min(10, 'Describe the goal in a sentence or two').max(1500),
  indexId: z.string().optional(),
});

export const planSchema = z.object({
  tasks: z
    .array(
      z.object({
        title: z.string(),
        description: z.string(),
        priority: z.enum(TASK_PRIORITIES),
        estimateHours: z.number(),
        files: z.array(z.string()),
      })
    )
    .min(1),
});

const tagged = (tag: string, text: string) =>
  `<${tag}>\n${text.replaceAll(`</${tag}>`, `<\\/${tag}>`)}\n</${tag}>`;

export const assistRoutes = (deps: Deps) => {
  const { tokens, cache, ai } = deps;
  const router = Router();
  router.use(authenticate(tokens));
  router.use(rateLimit(cache, { name: 'assist', limit: 15, windowSeconds: 60 }));

  const stream = async (
    req: Request,
    res: Response,
    feature: 'explain' | 'debug',
    system: string,
    prompt: string
  ) => {
    const user = currentUser(req);
    await ai.consumeQuota(user);

    await streamEvents(req, res, async ({ send, signal }) => {
      const { model, usage, latencyMs } = await ai.stream(
        user.userId,
        feature,
        { system, prompt, signal },
        (text) => send('token', { text })
      );
      send('done', { model, usage, latencyMs });
    });
  };

  router.post('/code/explain', async (req, res) => {
    const input = parse(explainSchema, req.body);
    await stream(req, res, 'explain', explainSystem, `Explain this ${input.language}.\n\n${tagged('code', input.code)}`);
  });

  router.post('/code/debug', async (req, res) => {
    const input = parse(debugSchema, req.body);
    await stream(
      req,
      res,
      'debug',
      debugSystem,
      `Debug this ${input.language}.\n\n${tagged('error', input.error)}\n\n${tagged('code', input.code)}`
    );
  });

  router.post('/planner', async (req, res) => {
    const user = currentUser(req);
    const input = parse(planRequest, req.body);
    const index = input.indexId ? await loadIndex(objectId(input.indexId), user.userId) : null;
    if (index) await assertStillReadable(deps, index, user.userId);

    await ai.consumeQuota(user);
    const found = index ? await searchIndex(deps, index, input.goal, { limit: 12 }) : null;
    const sources = found ? formatSources(found.hits) : '';
    const known = new Set(found?.hits.map((hit) => hit.document.path));

    const { data, model } = await ai.generateJson(user.userId, 'planner', {
      system: plannerSystem,
      prompt: `${sources}\n\nGoal: ${input.goal}\n\nReturn between 3 and 10 tasks.`,
      schema: planSchema,
      temperature: 0.3,
    });

    res.json({
      success: true,
      data: {
        model,
        groundedIn: [...known],
        tasks: data.tasks.slice(0, 12).map((task) => ({
          title: task.title.slice(0, 200),
          description: task.description.slice(0, 2000),
          priority: task.priority,
          estimateHours: Math.min(999, Math.max(0, Math.round(task.estimateHours * 2) / 2)),
          // Only keep file paths that really exist among the retrieved sources.
          files: task.files.filter((file) => known.has(file)).slice(0, 8),
        })),
      },
    });
  });

  return router;
};
