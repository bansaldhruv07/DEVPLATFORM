import { Router } from 'express';
import { Types } from 'mongoose';
import { z } from 'zod';
import { askSystem } from '../ai/prompts';
import type { Deps } from '../deps';
import { AppError, badRequest, notFound } from '../lib/errors';
import { streamEvents } from '../lib/sse';
import { objectId, parse } from '../lib/validate';
import { authenticate, currentUser } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { Chunk } from '../models/Chunk';
import { Conversation, MAX_EXCHANGES } from '../models/Conversation';
import { RepoIndex } from '../models/RepoIndex';
import { Analysis } from '../models/Analysis';
import { User } from '../models/User';
import { publicIndex } from '../rag/indexer';
import { chooseStrategy, formatSources, Hit } from '../rag/retriever';
import { parseRepoUrl } from '../services/github';
import { createJobRun, publicJob } from '../services/jobs';
import { assertStillReadable } from '../services/indexAccess';
import { BUSY_STATUSES, claimIndex } from '../services/indexClaim';
import { MAX_ATTEMPTS } from '../queue/indexQueue';
import { JobRun } from '../models/JobRun';

const STALE_JOB_MS = 15 * 60 * 1000;

const askSchema = z.object({
  question: z.string().trim().min(3, 'Ask a longer question').max(1000),
  /** The file the question is about, if any. */
  focusPath: z.string().max(500).optional(),
  /** Continue a saved conversation. Without it, a new one is started. */
  conversationId: z.string().regex(/^[a-f0-9]{24}$/i, 'Not a valid id').optional(),
});

/** Earlier exchanges given to the model, and how much of each answer. */
const HISTORY_EXCHANGES = 4;
const HISTORY_ANSWER_CHARS = 8000;

export const loadIndex = async (indexId: string, userId: string) => {
  const index = await RepoIndex.findOne({ _id: indexId, userId });
  if (!index) throw notFound('Repository not found');
  return index;
};

/** Find the chunks most relevant to a query. Falls back to keyword search if needed. */
export const searchIndex = async (
  { ai, retrievers }: Deps,
  index: Awaited<ReturnType<typeof loadIndex>>,
  query: string,
  options: { limit: number; signal?: AbortSignal; focusPath?: string }
) => {
  if (index.status !== 'ready') throw badRequest('This repository is still being indexed');

  const startedAt = Date.now();
  let queryVector: number[] | null = null;
  if (index.mode === 'hybrid') {
    try {
      [queryVector] = await ai.embed([query], 'query', options.signal);
    } catch {
      queryVector = null;
    }
  }
  const embedMs = Date.now() - startedAt;

  const retriever = await retrievers.load(index.id, index.updatedAt.getTime());
  const searchStarted = Date.now();
  const strategy = queryVector ? chooseStrategy(query) : ('keyword' as const);
  const hits = retriever.search(query, queryVector, {
    limit: options.limit,
    strategy,
    focusPath: options.focusPath,
  });

  return {
    hits,
    strategy,
    searched: retriever.documents.length,
    timings: { embedMs, searchMs: Date.now() - searchStarted },
  };
};

export const indexRoutes = (deps: Deps) => {
  const { env, tokens, cache, ai, github, githubFor, queue, retrievers, realtime } = deps;
  const router = Router();
  router.use(authenticate(tokens));

  const publicSource = (
    hit: Hit,
    index: Awaited<ReturnType<typeof loadIndex>>,
    position: number
  ) => {
    const { document } = hit;
    const path = document.path.split('/').map(encodeURIComponent).join('/');
    return {
      id: position + 1,
      path: document.path,
      language: document.language,
      startLine: document.startLine,
      endLine: document.endLine,
      content: document.content,
      // A permalink to the indexed commit, so the cited lines never move.
      url: `https://github.com/${index.owner}/${index.repo}/blob/${index.commitSha}/${path}#L${document.startLine}-L${document.endLine}`,
      keywordRank: hit.keywordRank,
      vectorRank: hit.vectorRank,
      similarity: hit.similarity,
      score: hit.score,
    };
  };

  router.get('/', async (req, res) => {
    const indexes = await RepoIndex.find({ userId: currentUser(req).userId }).sort({ updatedAt: -1 });
    res.json({ success: true, data: indexes.map(publicIndex) });
  });

  router.post(
    '/',
    rateLimit(cache, { name: 'index', limit: 10, windowSeconds: 600 }),
    async (req, res) => {
      const user = currentUser(req);
      const { url } = parse(z.object({ url: z.string().min(3).max(300) }), req.body);
      const input = parseRepoUrl(url);

      // Confirm it exists and is public before queueing, and use GitHub's spelling.
      const client = githubFor ? (await githubFor(user.userId)).client : github;
      const info = await client.getRepo(input.owner, input.repo);
      const [owner, repo] = info.full_name.split('/');

      const key = { userId: user.userId, owner, repo };
      let index = await RepoIndex.findOne(key);
      const busy =
        index &&
        BUSY_STATUSES.includes(index.status) &&
        Date.now() - index.updatedAt.getTime() < STALE_JOB_MS;

      /** Someone else's request got there first: report what is already under way. */
      const alreadyRunning = async () => {
        const current = await RepoIndex.findOne(key);
        res.status(202).json({ success: true, data: publicIndex(current!) });
      };

      if (index && busy) return alreadyRunning();

      if (!index && (await RepoIndex.countDocuments({ userId: user.userId })) >= env.INDEX_MAX_PER_USER) {
        throw badRequest(`You can index up to ${env.INDEX_MAX_PER_USER} repositories. Remove one first.`);
      }

      await ai.consumeQuota(user);

      const isPrivate = info.private;
      if (index) {
        index = await claimIndex(index._id, { staleAfterMs: STALE_JOB_MS, isPrivate });
        if (!index) return alreadyRunning();
      } else {
        const owningUser = await User.findById(user.userId).select('expiresAt');
        try {
          index = await RepoIndex.create({ ...key, isPrivate, expiresAt: owningUser?.expiresAt });
        } catch (error) {
          // The unique index allows one of several simultaneous requests to create it.
          if ((error as { code?: number }).code === 11000) return alreadyRunning();
          throw error;
        }
      }

      const job = await createJobRun(index, MAX_ATTEMPTS);
      // Announced before it is queued, so that this can never arrive after "running".
      realtime.toUser(String(index.userId), 'job:update', publicJob(job));
      try {
        await queue.enqueue(index.id, job.id);
      } catch {
        await job.set({ status: 'failed', error: 'The job queue is unavailable', finishedAt: new Date() }).save();
        index.set({ status: 'failed', error: 'The job queue is unavailable.' });
        await index.save();
        throw new AppError(503, 'The job queue is unavailable. Please try again.', 'queue_down');
      }

      res.status(202).json({ success: true, data: publicIndex(index) });
    }
  );

  router.get('/:indexId', async (req, res) => {
    const index = await loadIndex(objectId(req.params.indexId), currentUser(req).userId);
    res.json({ success: true, data: publicIndex(index) });
  });

  router.delete('/:indexId', async (req, res) => {
    const index = await loadIndex(objectId(req.params.indexId), currentUser(req).userId);
    await Chunk.deleteMany({ indexId: index._id });
    await Analysis.deleteMany({ indexId: index._id });
    await Conversation.deleteMany({ indexId: index._id });
    await JobRun.deleteMany({ indexId: index._id });
    await index.deleteOne();
    retrievers.forget(index.id);
    res.json({ success: true });
  });

  router.post(
    '/:indexId/ask',
    rateLimit(cache, { name: 'ask', limit: 15, windowSeconds: 60 }),
    async (req, res) => {
      const user = currentUser(req);
      const index = await loadIndex(objectId(req.params.indexId), user.userId);
      const { question, focusPath, conversationId } = parse(askSchema, req.body);
      if (index.status !== 'ready') throw badRequest('This repository is still being indexed');
      await assertStillReadable(deps, index, user.userId);

      // The server keeps the history, so a caller cannot invent what the model "said".
      const saved = conversationId
        ? await Conversation.findOne({ _id: conversationId, userId: user.userId, indexId: index._id })
        : null;
      if (conversationId && !saved) throw notFound('Conversation not found');
      if (saved && saved.exchanges.length >= MAX_EXCHANGES) {
        throw badRequest('This conversation is full. Start a new one.');
      }
      await ai.consumeQuota(user);

      const earlier = (saved?.exchanges ?? []).filter((e) => e.answer).slice(-HISTORY_EXCHANGES);
      const history = earlier.flatMap((e) => [
        { role: 'user' as const, text: e.question },
        { role: 'model' as const, text: e.answer.slice(0, HISTORY_ANSWER_CHARS) },
      ]);
      const id = saved?.id ?? new Types.ObjectId().toString();

      await streamEvents(req, res, async ({ send, signal }) => {
        // A follow-up such as "and where is it called?" needs the previous question to search well.
        const previous = earlier.at(-1)?.question;
        const query = previous ? `${previous}\n${question}` : question;
        const result = await searchIndex(deps, index, query, { limit: 8, signal, focusPath });

        const retrieval = {
          strategy: result.strategy,
          searched: result.searched,
          timings: result.timings,
          sources: result.hits.map((hit, i) => publicSource(hit, index, i)),
        };
        // The id is sent early, for a reader who stops before the end.
        send('retrieval', { ...retrieval, conversationId: id });

        let answer = '';
        const keep = async (extra: { model?: string; latencyMs?: number; stopped?: boolean }) => {
          const exchange = { question, answer, retrieval, ...extra };
          if (saved) {
            await Conversation.updateOne({ _id: saved._id }, { $push: { exchanges: exchange } });
          } else {
            const owner = await User.findById(user.userId).select('expiresAt');
            await Conversation.create({
              _id: id,
              userId: user.userId,
              indexId: index._id,
              repository: `${index.owner}/${index.repo}`,
              title: question.slice(0, 120),
              exchanges: [exchange],
              expiresAt: owner?.expiresAt,
            });
          }
        };

        if (result.hits.length === 0) {
          answer = 'Nothing in the indexed files matched that question. Try naming a function, file or feature.';
          send('token', { text: answer });
          await keep({});
          send('done', { conversationId: id });
          return;
        }

        try {
          const { model, usage, latencyMs } = await ai.stream(
            user.userId,
            'ask',
            {
              system: askSystem(`${index.owner}/${index.repo}`),
              prompt: `${formatSources(result.hits)}\n\n${focusPath ? `The question is about the file ${JSON.stringify(focusPath)}.\n` : ''}Question: ${question}`,
              history,
              signal,
            },
            (text) => {
              answer += text;
              send('token', { text });
            }
          );
          await keep({ model, latencyMs, stopped: signal.aborted });
          send('done', { model, usage, latencyMs, conversationId: id });
        } catch (error) {
          // Stopping part-way keeps what had arrived; a failure of the model keeps nothing.
          if (signal.aborted && answer) await keep({ stopped: true });
          throw error;
        }
      });
    }
  );

  return router;
};
