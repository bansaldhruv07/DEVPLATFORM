import { Router } from 'express';
import { z } from 'zod';
import { reviewSystem } from '../ai/prompts';
import type { Deps } from '../deps';
import { badRequest, notFound } from '../lib/errors';
import { watchForLeaving } from '../lib/http';
import { NEWEST_FIRST, olderThan, pageFields, toPage } from '../lib/pagination';
import { objectId, parse } from '../lib/validate';
import { authenticate, currentUser } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { Review } from '../models/Review';
import { User } from '../models/User';
import { DiffFile, parsePatch, parseUnifiedDiff } from '../review/diff';
import {
  groundFindings,
  reviewPrompt,
  reviewSchema,
  selectFiles,
  verdictFor,
} from '../review/reviewer';
import { parsePullUrl } from '../services/github';
import { notify } from '../services/notifications';

const createSchema = z
  .object({
    url: z.string().max(300).optional(),
    diff: z.string().max(200_000, 'That diff is too large').optional(),
  })
  .refine((body) => Boolean(body.url) !== Boolean(body.diff), {
    message: 'Provide either a pull request link or a diff',
  });

const publicReview = (review: InstanceType<typeof Review>) => {
  const { _id, userId, expiresAt, __v, ...rest } = review.toObject();
  return { id: String(_id), ...rest };
};

export const reviewRoutes = ({ tokens, cache, ai, github, realtime }: Deps) => {
  const router = Router();
  router.use(authenticate(tokens));

  /** Turn either kind of input into parsed files. */
  const loadChange = async (input: z.infer<typeof createSchema>) => {
    if (input.diff) {
      return { title: 'Pasted diff', sourceUrl: undefined, files: parseUnifiedDiff(input.diff), missing: [] as string[] };
    }

    const { owner, repo, number } = parsePullUrl(input.url!);
    await github.getRepo(owner, repo); // Refuses private repositories.
    const [pull, changed] = await Promise.all([
      github.getPull(owner, repo, number),
      github.getPullFiles(owner, repo, number),
    ]);

    const files: DiffFile[] = [];
    const missing: string[] = [];
    for (const file of changed) {
      // GitHub omits the patch for binary and very large files.
      if (file.patch) files.push(parsePatch(file.filename, file.patch));
      else missing.push(file.filename);
    }

    return {
      title: `${owner}/${repo} #${number}: ${pull.title}`.slice(0, 300),
      sourceUrl: pull.html_url,
      files,
      missing,
    };
  };

  router.post(
    '/',
    rateLimit(cache, { name: 'review', limit: 8, windowSeconds: 60 }),
    async (req, res) => {
      const user = currentUser(req);
      // The review carries on if the person leaves the page, so tell them when it is ready.
      const left = watchForLeaving(res);
      const change = await loadChange(parse(createSchema, req.body));
      const { included, skipped } = selectFiles(change.files);

      if (included.length === 0) {
        throw badRequest('There are no reviewable code changes here. Paste a unified diff, as printed by "git diff".');
      }

      await ai.consumeQuota(user);
      const startedAt = Date.now();
      const { data, model, usage } = await ai.generateJson(user.userId, 'review', {
        system: reviewSystem,
        prompt: reviewPrompt(change.title, included),
        schema: reviewSchema,
        temperature: 0.1,
      });

      const { findings, discarded } = groundFindings(data.findings, included);
      const owner = await User.findById(user.userId).select('expiresAt');

      const review = await Review.create({
        userId: user.userId,
        title: change.title,
        sourceUrl: change.sourceUrl,
        summary: data.summary,
        verdict: verdictFor(findings),
        findings,
        files: included,
        stats: {
          files: included.length,
          additions: included.reduce((sum, f) => sum + f.additions, 0),
          deletions: included.reduce((sum, f) => sum + f.deletions, 0),
          skipped: [...change.missing, ...skipped],
          discarded,
          latencyMs: Date.now() - startedAt,
          tokens: usage.inputTokens + usage.outputTokens,
        },
        model,
        expiresAt: owner?.expiresAt,
      });

      if (left()) {
        await notify(
          user.userId,
          {
            category: 'analyses',
            tone: 'good',
            title: 'Your review is ready',
            body: review.title,
            link: `/dashboard/review?open=${review.id}`,
          },
          realtime
        );
      }
      res.status(201).json({ success: true, data: publicReview(review) });
    }
  );

  router.get('/', async (req, res) => {
    const { limit, cursor } = parse(z.object(pageFields(20)), req.query);
    const rows = await Review.find({ userId: currentUser(req).userId, ...olderThan(cursor) })
      // Only enough of each finding to count them.
      .select('title verdict createdAt findings.severity')
      .sort(NEWEST_FIRST)
      .limit(limit + 1);
    const { items, nextCursor } = toPage(rows, limit);

    res.json({
      success: true,
      data: items.map((r) => ({
        id: r.id,
        title: r.title,
        verdict: r.verdict,
        createdAt: r.get('createdAt'),
        findingCount: (r.findings as unknown[]).length,
      })),
      meta: { nextCursor },
    });
  });

  const requireReview = async (reviewId: string, userId: string) => {
    const review = await Review.findOne({ _id: reviewId, userId });
    if (!review) throw notFound('Review not found');
    return review;
  };

  router.get('/:reviewId', async (req, res) => {
    const review = await requireReview(objectId(req.params.reviewId), currentUser(req).userId);
    res.json({ success: true, data: publicReview(review) });
  });

  router.delete('/:reviewId', async (req, res) => {
    const review = await requireReview(objectId(req.params.reviewId), currentUser(req).userId);
    await review.deleteOne();
    res.json({ success: true });
  });

  return router;
};
