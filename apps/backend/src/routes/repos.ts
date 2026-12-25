import { Router } from 'express';
import { z } from 'zod';
import { summarySystem } from '../ai/prompts';
import type { Deps } from '../deps';
import { streamEvents } from '../lib/sse';
import { parse } from '../lib/validate';
import { authenticate, currentUser } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { parseRepoUrl } from '../services/github';
import { scoreRepository } from '../services/healthScore';

const CACHE_SECONDS = 60 * 60;
const urlSchema = z.object({ url: z.string().min(3).max(300) });

export const repoRoutes = ({ tokens, cache, ai, github }: Deps) => {
  const router = Router();
  router.use(authenticate(tokens));
  router.use(rateLimit(cache, { name: 'repos', limit: 20, windowSeconds: 60 }));

  const analyse = async (owner: string, repo: string) => {
    const info = await github.getRepo(owner, repo);

    // Secondary data is optional: one failing call should not sink the whole report.
    const [languages, activity, readme, contributors] = await Promise.all([
      github.getLanguages(owner, repo).catch(() => ({}) as Record<string, number>),
      github.getCommitActivity(owner, repo).catch(() => []),
      github.getReadme(owner, repo).catch(() => null),
      github.getContributorCount(owner, repo).catch(() => 0),
    ]);

    const daysSinceLastPush = Math.floor((Date.now() - Date.parse(info.pushed_at)) / 86_400_000);
    const recent = activity.slice(-12);
    const weeklyCommits = recent.length
      ? recent.reduce((sum, week) => sum + week.total, 0) / recent.length
      : null;
    const totalBytes = Object.values(languages).reduce((a, b) => a + b, 0);

    return {
      repository: {
        fullName: info.full_name,
        name: info.name,
        description: info.description,
        url: info.html_url,
        stars: info.stargazers_count,
        forks: info.forks_count,
        openIssues: info.open_issues_count,
        watchers: info.subscribers_count,
        language: info.language,
        license: info.license?.name ?? null,
        createdAt: info.created_at,
        lastPush: info.pushed_at,
      },
      health: scoreRepository({
        stars: info.stargazers_count,
        forks: info.forks_count,
        openIssues: info.open_issues_count,
        hasReadme: readme !== null,
        hasLicense: Boolean(info.license),
        daysSinceLastPush,
        contributors,
        weeklyCommits,
      }),
      languages: Object.entries(languages)
        .map(([name, bytes]) => ({ name, share: totalBytes ? (bytes / totalBytes) * 100 : 0 }))
        .sort((a, b) => b.share - a.share),
      activity: activity.slice(-52).map((w) => ({ week: w.week, commits: w.total })),
      metrics: { contributors, weeklyCommits, daysSinceLastPush },
      readme: readme?.slice(0, 4000) ?? '',
    };
  };

  const report = async (url: string) => {
    const { owner, repo } = parseRepoUrl(url);
    const key = `repo:health:${owner}/${repo}`.toLowerCase();
    const cached = await cache.get<Awaited<ReturnType<typeof analyse>>>(key);
    if (cached) return { data: cached, cached: true };

    const data = await analyse(owner, repo);
    // Incomplete commit statistics are retried soon instead of being cached for an hour.
    await cache.set(key, data, data.activity.length ? CACHE_SECONDS : 60);
    return { data, cached: false };
  };

  router.post('/health', async (req, res) => {
    const { url } = parse(urlSchema, req.body);
    const { data, cached } = await report(url);
    const { readme, ...visible } = data;
    res.json({ success: true, data: visible, meta: { cached } });
  });

  router.post('/summary', async (req, res) => {
    const user = currentUser(req);
    const { url } = parse(urlSchema, req.body);
    const { data } = await report(url);
    await ai.consumeQuota(user);

    await streamEvents(req, res, async ({ send, signal }) => {
      const { repository, health, languages, metrics, readme } = data;
      const facts = JSON.stringify({ repository, score: health.breakdown, languages: languages.slice(0, 6), metrics });
      const { model, usage, latencyMs } = await ai.stream(
        user.userId,
        'summary',
        {
          system: summarySystem,
          prompt: `Metrics: ${facts}\n\n<source>\n${readme.replaceAll('</source>', '')}\n</source>`,
          signal,
        },
        (text) => send('token', { text })
      );
      send('done', { model, usage, latencyMs });
    });
  });

  return router;
};
