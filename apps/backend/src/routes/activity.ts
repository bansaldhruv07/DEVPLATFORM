import { Router } from 'express';
import type { Deps } from '../deps';
import { z } from 'zod';
import { objectId, parse } from '../lib/validate';
import { authenticate, currentUser } from '../middleware/auth';
import { requireBoard } from '../services/boards';
import { recentActivity } from '../services/activity';

export const activityRoutes = ({ tokens }: Deps) => {
  const router = Router();

  router.get('/activity', authenticate(tokens), async (req, res) => {
    const { userId } = currentUser(req);
    const { boardId } = parse(z.object({ boardId: z.string().optional() }), req.query);
    // Asking about one project needs membership of it.
    if (boardId) await requireBoard(objectId(boardId), userId);
    res.json({ success: true, data: await recentActivity(userId, 20, boardId) });
  });

  return router;
};
