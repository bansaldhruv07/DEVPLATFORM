import { Router } from 'express';
import { z } from 'zod';
import type { Deps } from '../deps';
import { notFound } from '../lib/errors';
import { NEWEST_FIRST, olderThan, pageFields, toPage } from '../lib/pagination';
import { objectId, parse } from '../lib/validate';
import { authenticate, currentUser } from '../middleware/auth';
import { Conversation } from '../models/Conversation';
import { RepoIndex } from '../models/RepoIndex';
import { assertStillReadable } from '../services/indexAccess';

const listQuery = z.object({ ...pageFields(20), indexId: z.string().regex(/^[a-f0-9]{24}$/i).optional() });

export const conversationRoutes = (deps: Deps) => {
  const router = Router();
  router.use(authenticate(deps.tokens));

  router.get('/', async (req, res) => {
    const { userId } = currentUser(req);
    const { limit, cursor, indexId } = parse(listQuery, req.query);
    const rows = await Conversation.find({ userId, ...(indexId ? { indexId } : {}), ...olderThan(cursor) })
      .select('indexId repository title createdAt')
      .sort(NEWEST_FIRST)
      .limit(limit + 1);
    const { items, nextCursor } = toPage(rows, limit);
    res.json({
      success: true,
      data: items.map((c) => ({
        id: c.id as string,
        indexId: String(c.indexId),
        repository: c.repository,
        title: c.title,
        createdAt: c.get('createdAt'),
      })),
      meta: { nextCursor },
    });
  });

  router.get('/:id', async (req, res) => {
    const { userId } = currentUser(req);
    const conversation = await Conversation.findOne({ _id: objectId(req.params.id), userId });
    if (!conversation) throw notFound('Conversation not found');
    // The answers quote the code, so the right to read it is checked again.
    const index = await RepoIndex.findOne({ _id: conversation.indexId, userId });
    if (!index) throw notFound('Conversation not found');
    await assertStillReadable(deps, index, userId);

    res.json({
      success: true,
      data: {
        id: conversation.id as string,
        indexId: String(conversation.indexId),
        repository: conversation.repository,
        title: conversation.title,
        exchanges: conversation.exchanges,
      },
    });
  });

  router.delete('/:id', async (req, res) => {
    const { userId } = currentUser(req);
    const result = await Conversation.deleteOne({ _id: objectId(req.params.id), userId });
    if (!result.deletedCount) throw notFound('Conversation not found');
    res.json({ success: true });
  });

  return router;
};
