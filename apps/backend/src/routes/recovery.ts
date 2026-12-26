/** Password reset and email confirmation. Mounted inside the auth routes. */
import { Router } from 'express';
import { z } from 'zod';
import { allowedOrigins } from '../config/env';
import logger from '../config/logger';
import type { Deps } from '../deps';
import { AppError, badRequest, notFound } from '../lib/errors';
import { newPassword } from '../lib/password';
import { parse } from '../lib/validate';
import { authenticate, currentUser } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { EmailToken } from '../models/EmailToken';
import { Session } from '../models/Session';
import { User } from '../models/User';
import { sendPasswordReset, sendVerification } from '../services/accountEmails';
import { consumeEmailToken } from '../services/emailTokens';

const forgotSchema = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address')),
});
const token = z.string().min(20).max(100);
const resetSchema = z.strictObject({ token, password: newPassword });
const verifySchema = z.strictObject({ token });

const spent = () =>
  badRequest('That link has expired or has already been used. Ask for a new one.');

const unavailable = () =>
  new AppError(503, 'Email is not set up on this server', 'email_unavailable');

export const recoveryRoutes = ({ env, tokens, cache, realtime, mailer }: Deps) => {
  const router = Router();
  const failClosed = env.NODE_ENV === 'production';
  const site = allowedOrigins(env)[0];

  const limit = (name: string, max: number, key?: Parameters<typeof rateLimit>[1]['key']) =>
    rateLimit(cache, { name, limit: max, windowSeconds: 3600, failClosed, key });

  router.post(
    '/password/forgot',
    limit('forgot', 20),
    // Per address too, so that nobody's inbox can be flooded from many machines.
    limit('forgot-account', 3, (req) => String(req.body?.email ?? '').toLowerCase().slice(0, 200)),
    async (req, res) => {
      if (!mailer) throw unavailable();
      const { email } = parse(forgotSchema, req.body);

      // The answer is the same, and just as quick, whether or not the account exists,
      // so this form cannot be used to find out who has one.
      res.json({ success: true });

      try {
        const user = await User.findOne({ email, isDemo: false });
        if (user) await sendPasswordReset(mailer, site, user);
      } catch (error) {
        logger.warn('Could not send a password reset', { error: (error as Error).message });
      }
    }
  );

  router.post('/password/reset', limit('reset', 20), async (req, res) => {
    const input = parse(resetSchema, req.body);
    const userId = await consumeEmailToken(input.token, 'reset');
    const user = userId ? await User.findById(userId) : null;
    if (!user) throw spent();

    // If the address was never confirmed, whoever made this account with a password may
    // not own it. Their GitHub connection must not survive the real owner taking over.
    const distrustGitHub = !user.emailVerified && user.hasPassword && Boolean(user.github?.id);

    user.password = input.password; // Hashed by the model before saving.
    user.hasPassword = true;
    user.emailVerified = true; // Following the link proves that the inbox is theirs.
    user.tokenVersion += 1;
    await user.save();
    if (distrustGitHub) await User.updateOne({ _id: user._id }, { $unset: { github: 1 } });

    await Promise.all([
      Session.deleteMany({ userId: user._id }),
      EmailToken.deleteMany({ userId: user._id }),
    ]);
    realtime.disconnectUser(user.id);
    res.json({ success: true });
  });

  router.post('/email/verify', limit('verify', 30), async (req, res) => {
    const userId = await consumeEmailToken(parse(verifySchema, req.body).token, 'verify');
    if (!userId) throw spent();
    await User.updateOne({ _id: userId }, { emailVerified: true });
    res.json({ success: true });
  });

  router.post(
    '/email/resend',
    authenticate(tokens),
    limit('resend', 3),
    async (req, res) => {
      if (!mailer) throw unavailable();
      const user = await User.findById(currentUser(req).userId);
      if (!user) throw notFound('Account not found');
      if (user.isDemo || user.emailVerified) {
        res.json({ success: true, data: { sent: false } });
        return;
      }

      try {
        await sendVerification(mailer, site, user);
      } catch (error) {
        logger.warn('Could not send a confirmation email', { error: (error as Error).message });
        throw new AppError(502, 'The email could not be sent. Please try again later.', 'email_failed');
      }
      res.json({ success: true, data: { sent: true } });
    }
  );

  return router;
};
