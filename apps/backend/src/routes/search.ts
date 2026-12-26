/**
 * Search by name across everything the caller can reach. Each query is limited to
 * their own records, or to boards they belong to, before the text is matched.
 */
import { Router } from 'express';
import type { Model, QueryFilter } from 'mongoose';
import { z } from 'zod';
import type { Deps } from '../deps';
import { NEWEST_FIRST, olderThan, pageFields, toPage } from '../lib/pagination';
import { parse } from '../lib/validate';
import { authenticate, currentUser } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { Analysis } from '../models/Analysis';
import { Board } from '../models/Board';
import { Conversation } from '../models/Conversation';
import { Repository } from '../models/Repository';
import { Review } from '../models/Review';
import { Task } from '../models/Task';

export const SEARCH_TYPES = ['projects', 'tasks', 'repositories', 'conversations', 'analyses', 'reviews'] as const;
type SearchType = (typeof SEARCH_TYPES)[number];

/** How many of each kind the overview shows. */
const PREVIEW = 5;

const query = z.object({
  ...pageFields(20),
  q: z.string().trim().min(2, 'Type at least 2 characters').max(100),
  type: z.enum(SEARCH_TYPES).optional(),
});

/** What the person typed is text to find, never a pattern. */
const contains = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

interface Result {
  id: string;
  title: string;
  detail: string;
  href: string;
}

interface Source<T> {
  model: Model<T>;
  filter: QueryFilter<T>;
  select: string;
  present: (row: any) => Result;
}

const run = async <T>(source: Source<T>, limit: number, cursor?: string) => {
  const rows = await source.model
    // Combined with $and, because both the match and the cursor may use $or.
    .find({ $and: [source.filter, olderThan(cursor)] } as QueryFilter<T>)
    .select(`${source.select} createdAt`)
    .sort(NEWEST_FIRST)
    .limit(limit + 1);
  const { items, nextCursor } = toPage(rows as any[], limit);
  return { items: items.map(source.present), nextCursor };
};

export const searchRoutes = ({ tokens, cache }: Deps) => {
  const router = Router();
  router.use(authenticate(tokens));
  router.use(rateLimit(cache, { name: 'search', limit: 120, windowSeconds: 60 }));

  router.get('/', async (req, res) => {
    const { userId } = currentUser(req);
    const { q, type, limit, cursor } = parse(query, req.query);
    const match = contains(q);
    const boards = await Board.find({ memberIds: userId }).select('name');
    const boardNames = new Map(boards.map((b) => [b.id as string, b.name]));
    const [owner, repo] = q.split('/', 2);

    const sources: Record<SearchType, Source<any>> = {
      projects: {
        model: Board,
        filter: { memberIds: userId, $or: [{ name: match }, { description: match }] },
        select: 'name description',
        present: (b) => ({ id: b.id, title: b.name, detail: b.description, href: `/dashboard/projects/${b.id}` }),
      },
      tasks: {
        model: Task,
        filter: { boardId: { $in: boards.map((b) => b._id) }, $or: [{ title: match }, { description: match }] },
        select: 'title status boardId',
        present: (t) => ({
          id: t.id,
          title: t.title,
          detail: `${boardNames.get(String(t.boardId)) ?? ''} · ${t.status}`,
          href: `/dashboard/kanban?board=${t.boardId}&task=${t.id}`,
        }),
      },
      repositories: {
        model: Repository,
        filter: {
          userId,
          // "owner/name" is how people write a repository, though the parts are stored apart.
          $or:
            repo === undefined
              ? [{ owner: match }, { repo: match }, { description: match }]
              : [{ owner: contains(owner), repo: contains(repo) }, { description: match }],
        },
        select: 'owner repo description',
        present: (r) => ({
          id: r.id,
          title: `${r.owner}/${r.repo}`,
          detail: r.description,
          href: `/dashboard/repositories/${r.id}`,
        }),
      },
      conversations: {
        model: Conversation,
        filter: { userId, $or: [{ title: match }, { 'exchanges.question': match }] },
        select: 'title repository indexId',
        present: (c) => ({
          id: c.id,
          title: c.title,
          detail: c.repository,
          href: `/dashboard/ask?repo=${c.indexId}&conversation=${c.id}`,
        }),
      },
      analyses: {
        model: Analysis,
        filter: { userId, $or: [{ title: match }, { repository: match }] },
        select: 'title repository',
        present: (a) => ({ id: a.id, title: a.title, detail: a.repository, href: `/dashboard/analyses?open=${a.id}` }),
      },
      reviews: {
        model: Review,
        filter: { userId, title: match },
        select: 'title verdict',
        present: (r) => ({
          id: r.id,
          title: r.title,
          detail: r.verdict.replace('_', ' '),
          href: `/dashboard/review?open=${r.id}`,
        }),
      },
    };

    if (type) {
      const { items, nextCursor } = await run(sources[type], limit, cursor);
      res.json({ success: true, data: { groups: [{ type, items, more: Boolean(nextCursor) }] }, meta: { nextCursor } });
      return;
    }

    const groups = await Promise.all(
      SEARCH_TYPES.map(async (name) => {
        const { items, nextCursor } = await run(sources[name], PREVIEW);
        return { type: name, items, more: Boolean(nextCursor) };
      })
    );
    res.json({ success: true, data: { groups: groups.filter((g) => g.items.length > 0) } });
  });

  return router;
};
