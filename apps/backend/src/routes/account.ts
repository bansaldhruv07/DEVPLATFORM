import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { Deps } from '../deps';
import { badRequest, notFound } from '../lib/errors';
import { newPassword } from '../lib/password';
import { parse } from '../lib/validate';
import { authenticate, currentUser } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { EmailToken } from '../models/EmailToken';
import { Session } from '../models/Session';
import { User, UserDoc } from '../models/User';
import { deleteAccount } from '../services/account';
import { NOTIFICATION_CATEGORIES } from '../services/notifications';

const nameSchema = z.strictObject({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(50),
});
const passwordSchema = z.strictObject({
  // Not needed by an account that does not have a password yet.
  currentPassword: z.string().max(200).default(''),
  newPassword,
});
const preferences = z.strictObject({
  muted: z.array(z.enum(NOTIFICATION_CATEGORIES)).max(NOTIFICATION_CATEGORIES.length),
});
const deleteSchema = z.strictObject({ password: z.string().max(200).optional() });

const profile = (user: UserDoc) => ({
  id: user.id as string,
  name: user.name,
  email: user.email,
  isDemo: user.isDemo,
  hasPassword: user.hasPassword,
  emailVerified: user.emailVerified,
  githubLogin: user.github?.login ?? null,
  mutedNotifications: user.mutedNotifications,
  createdAt: user.get('createdAt'),
});

export const accountRoutes = ({ env, tokens, cache, realtime }: Deps) => {
  const router = Router();
  router.use(authenticate(tokens));

  // Both actions check a password, so guessing is limited here as well.
  const careful = rateLimit(cache, {
    name: 'account',
    limit: 10,
    windowSeconds: 900,
    failClosed: env.NODE_ENV === 'production',
  });

  const load = async (userId: string) => {
    const user = await User.findById(userId).select('+password');
    if (!user) throw notFound('Account not found');
    return user;
  };

  router.get('/', async (req, res) => {
    res.json({ success: true, data: profile(await load(currentUser(req).userId)) });
  });

  router.patch('/', async (req, res) => {
    const user = await load(currentUser(req).userId);
    user.name = parse(nameSchema, req.body).name;
    await user.save();
    res.json({ success: true, data: profile(user) });
  });

  router.put('/notifications', async (req, res) => {
    const { muted } = parse(preferences, req.body);
    const user = await load(currentUser(req).userId);
    user.set({ mutedNotifications: [...new Set(muted)] });
    await user.save();
    res.json({ success: true, data: profile(user) });
  });

  router.post('/password', careful, async (req, res) => {
    const { userId, sid, isDemo } = currentUser(req);
    if (isDemo) throw badRequest('Demo accounts have no password to change');

    const { currentPassword, newPassword } = parse(passwordSchema, req.body);
    const user = await load(userId);
    if (user.hasPassword && !(await bcrypt.compare(currentPassword, user.password))) {
      throw badRequest('Your current password is not correct');
    }
    user.password = newPassword; // Hashed by the model before saving.
    user.hasPassword = true;
    await user.save();

    // Anyone signed in elsewhere has to use the new password.
    await Session.deleteMany({ userId, _id: { $ne: sid } });
    // A reset link asked for earlier must not be able to undo this.
    await EmailToken.deleteMany({ userId, purpose: 'reset' });
    res.json({ success: true });
  });

  router.delete('/github', careful, async (req, res) => {
    const user = await load(currentUser(req).userId);
    if (!user.hasPassword) {
      throw badRequest('Set a password first, or you would have no way to sign in');
    }
    await User.updateOne({ _id: user._id }, { $unset: { github: 1 } });
    res.json({ success: true });
  });

  router.delete('/', careful, async (req, res) => {
    const { userId, isDemo } = currentUser(req);
    const { password } = parse(deleteSchema, req.body);
    const user = await load(userId);
    if (!isDemo && user.hasPassword && !(await bcrypt.compare(password ?? '', user.password))) {
      throw badRequest('Enter your password to delete the account');
    }

    const result = await deleteAccount(userId);
    result.closedBoardIds.forEach((id) => realtime.closeBoard(id));
    realtime.disconnectUser(userId);
    res.json({
      success: true,
      data: { boardsDeleted: result.boardsDeleted, boardsTransferred: result.boardsTransferred },
    });
  });

  return router;
};
