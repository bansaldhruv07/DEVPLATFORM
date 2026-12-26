import { Router } from 'express';
import { z } from 'zod';
import { documentSystem, issueSystem } from '../ai/prompts';
import type { Deps } from '../deps';
import { badRequest, notFound } from '../lib/errors';
import { watchForLeaving } from '../lib/http';
import { streamEvents } from '../lib/sse';
import { NEWEST_FIRST, olderThan, pageFields, toPage } from '../lib/pagination';
import { objectId, parse } from '../lib/validate';
import { authenticate, currentUser } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { Analysis } from '../models/Analysis';
import { RepoIndex } from '../models/RepoIndex';
import { User } from '../models/User';
import { formatSources, Hit, SearchDocument } from '../rag/retriever';
import { parseIssueUrl } from '../services/github';
import { assertStillReadable } from '../services/indexAccess';
import { notify } from '../services/notifications';
import { loadIndex, searchIndex } from './indexes';

/** What each document is about, and the searches that find the code for it. */
const DOCUMENTS = {
  readme: {
    title: 'README',
    queries: ['project setup install usage', 'entry point server start', 'configuration environment variables'],
    ask: 'Write a README: what it does, how to install and run it, configuration, and how it is organised.',
  },
  architecture: {
    title: 'Architecture overview',
    queries: ['entry point application startup', 'routes controllers handlers', 'data models schema database', 'background jobs queue', 'error handling'],
    ask: 'Explain the architecture: main components, how a request or run flows through them, the data model and notable design decisions. End with the architectural risks you can see, most serious first, each naming the file it comes from.',
  },
  api: {
    title: 'API reference',
    queries: ['public exported functions', 'routes api endpoints', 'request validation parameters', 'types interfaces options'],
    ask: 'Document the public interface (HTTP endpoints or exported functions): name, inputs, outputs and errors.',
  },
} as const;

const MANIFEST = /(^|\/)(readme(\.md)?|package\.json|pyproject\.toml|go\.mod|cargo\.toml|pom\.xml)$/i;
const MAX_SOURCES = 18;
const MAX_PATHS = 300;

const documentSchema = z.object({ kind: z.enum(['readme', 'architecture', 'api']) });

const issueRequest = z
  .object({ url: z.string().max(300).optional(), text: z.string().trim().max(6000).optional() })
  .refine((v) => Boolean(v.url) !== Boolean(v.text && v.text.length >= 15), {
    message: 'Give either an issue link or a description of at least 15 characters',
  });

export const issueSchema = z.object({
  title: z.string(),
  likelyCause: z.string(),
  confidence: z.enum(['low', 'medium', 'high']),
  files: z.array(z.object({ path: z.string(), reason: z.string() })),
  steps: z.array(z.string()),
  risks: z.array(z.string()),
});

const asSource = ({ path, startLine, endLine }: SearchDocument) => ({ path, startLine, endLine });

export const analysisRoutes = (deps: Deps) => {
  const { tokens, cache, ai, github, githubFor, retrievers, realtime } = deps;
  const router = Router();
  router.use(authenticate(tokens));

  const generate = rateLimit(cache, { name: 'analyses', limit: 8, windowSeconds: 60 });

  const save = async (
    userId: string,
    index: Awaited<ReturnType<typeof loadIndex>>,
    data: Record<string, unknown>
  ) => {
    const owner = await User.findById(userId).select('expiresAt');
    return Analysis.create({
      ...data,
      userId,
      indexId: index._id,
      repository: `${index.owner}/${index.repo}`,
      commitSha: index.commitSha,
      expiresAt: owner?.expiresAt,
    });
  };

  const view = (analysis: InstanceType<typeof Analysis>) => {
    const { _id, userId, expiresAt, __v, ...rest } = analysis.toObject();
    return { id: String(_id), ...rest };
  };

  router.get('/', async (req, res) => {
    const { limit, cursor, repository } = parse(
      z.object({ ...pageFields(30), repository: z.string().max(200).optional() }),
      req.query
    );
    const rows = await Analysis.find({
      userId: currentUser(req).userId,
      ...(repository ? { repository } : {}),
      ...olderThan(cursor),
    })
      .select('repository kind title createdAt')
      .sort(NEWEST_FIRST)
      .limit(limit + 1);
    const { items, nextCursor } = toPage(rows, limit);
    res.json({
      success: true,
      data: items.map((a) => ({
        id: a.id as string,
        repository: a.repository,
        kind: a.kind,
        title: a.title,
        createdAt: a.get('createdAt'),
      })),
      meta: { nextCursor },
    });
  });

  const load = async (id: string, userId: string) => {
    const analysis = await Analysis.findOne({ _id: id, userId });
    if (!analysis) throw notFound('Analysis not found');
    return analysis;
  };

  router.get('/:id', async (req, res) => {
    const { userId } = currentUser(req);
    const analysis = await load(objectId(req.params.id), userId);
    // It quotes the code, so the right to read the repository is checked again.
    const index = await RepoIndex.findOne({ _id: analysis.indexId, userId });
    if (!index) throw notFound('Analysis not found');
    await assertStillReadable(deps, index, userId);
    res.json({ success: true, data: view(analysis) });
  });

  router.delete('/:id', async (req, res) => {
    const analysis = await load(objectId(req.params.id), currentUser(req).userId);
    await analysis.deleteOne();
    res.json({ success: true });
  });

  router.post('/documents/:indexId', generate, async (req, res) => {
    const user = currentUser(req);
    const index = await loadIndex(objectId(req.params.indexId), user.userId);
    const { kind } = parse(documentSchema, req.body);
    if (index.status !== 'ready') throw badRequest('This repository is still being indexed');
    await assertStillReadable(deps, index, user.userId);
    await ai.consumeQuota(user);

    await streamEvents(req, res, async ({ send, signal }) => {
      const spec = DOCUMENTS[kind];
      const retriever = await retrievers.load(index.id, index.updatedAt.getTime());

      // The manifest and README first, then what each search finds, without repeats.
      const chosen = new Map<string, SearchDocument>();
      const add = (doc: SearchDocument) => {
        if (chosen.size < MAX_SOURCES) chosen.set(`${doc.path}:${doc.startLine}`, doc);
      };
      retriever.documents.filter((d) => MANIFEST.test(d.path) && d.startLine === 1).slice(0, 4).forEach(add);
      for (const query of spec.queries) {
        const { hits } = await searchIndex(deps, index, query, { limit: 4, signal });
        hits.forEach((hit: Hit) => add(hit.document));
      }

      const documents = [...chosen.values()];
      const paths = [...new Set(retriever.documents.map((d) => d.path))].slice(0, MAX_PATHS);
      send('sources', documents.map(asSource));

      const hits = documents.map((document) => ({ document }) as Hit);
      const { text, model, usage, latencyMs } = await ai.stream(
        user.userId,
        'document',
        {
          system: documentSystem(`${index.owner}/${index.repo}`),
          prompt: `Indexed files:\n${paths.join('\n')}\n\n${formatSources(hits)}\n\n${spec.ask}`,
          signal,
        },
        (piece) => send('token', { text: piece })
      );

      const saved = await save(user.userId, index, {
        kind,
        title: spec.title,
        content: text,
        sources: documents.map(asSource),
        model,
      });
      send('done', { id: saved.id, model, usage, latencyMs });
    });
  });

  router.post('/issues/:indexId', generate, async (req, res) => {
    const user = currentUser(req);
    const left = watchForLeaving(res);
    const index = await loadIndex(objectId(req.params.indexId), user.userId);
    const input = parse(issueRequest, req.body);
    await assertStillReadable(deps, index, user.userId);

    let title = '';
    let body = input.text ?? '';
    let url: string | undefined;
    if (input.url) {
      const ref = parseIssueUrl(input.url);
      if (`${ref.owner}/${ref.repo}`.toLowerCase() !== `${index.owner}/${index.repo}`.toLowerCase()) {
        throw badRequest('That issue belongs to a different repository');
      }
      const client = githubFor ? (await githubFor(user.userId)).client : github;
      const issue = await client.getIssue(index.owner, index.repo, ref.number);
      title = issue.title;
      body = `${issue.title}\n\n${issue.body ?? ''}`.slice(0, 6000);
      url = issue.html_url;
    }

    await ai.consumeQuota(user);
    const { hits } = await searchIndex(deps, index, body.slice(0, 2000), { limit: 12 });
    const known = new Set(hits.map((hit) => hit.document.path));

    const { data, model } = await ai.generateJson(user.userId, 'issue', {
      system: issueSystem,
      prompt: `${formatSources(hits)}\n\n<issue>\n${body.replaceAll('</issue>', '<\\/issue>')}\n</issue>\n\nAnalyse this issue against the sources.`,
      schema: issueSchema,
      temperature: 0.2,
    });

    const saved = await save(user.userId, index, {
      kind: 'issue',
      title: (title || data.title).slice(0, 300),
      issue: {
        likelyCause: data.likelyCause.slice(0, 3000),
        confidence: data.confidence,
        // Only files that were actually retrieved: an invented path is dropped.
        files: data.files.filter((f) => known.has(f.path)).slice(0, 8),
        steps: data.steps.slice(0, 10),
        risks: data.risks.slice(0, 6),
        url,
      },
      sources: hits.map((hit) => asSource(hit.document)),
      model,
    });
    if (left()) {
      await notify(
        user.userId,
        {
          category: 'analyses',
          tone: 'good',
          title: 'Your issue analysis is ready',
          body: saved.title,
          link: `/dashboard/analyses?open=${saved.id}`,
        },
        realtime
      );
    }
    res.status(201).json({ success: true, data: view(saved) });
  });

  return router;
};
