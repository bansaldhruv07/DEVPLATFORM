import { Router } from 'express';
import type { Deps } from '../deps';
import { authenticate, currentUser } from '../middleware/auth';
import { recentActivity } from '../services/activity';

export const activityRoutes = ({ tokens }: Deps) => {
  const router = Router();

  router.get('/activity', authenticate(tokens), async (req, res) => {
    res.json({ success: true, data: await recentActivity(currentUser(req).userId) });
  });

  return router;
};
