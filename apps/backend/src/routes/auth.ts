import { Router, Request, Response, CookieOptions } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { Deps } from '../deps';
import { AppError, unauthorized } from '../lib/errors';
import { parse } from '../lib/validate';
import { rateLimit } from '../middleware/rateLimit';
import { User, UserDoc } from '../models/User';
import { createBoard } from '../services/boards';
import { createDemoUser } from '../services/demo';

const COOKIE = 'dp_refresh';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address'));

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(50),
  email,
  // bcrypt only reads the first 72 bytes, so longer passwords would be misleading.
  password: z.string().min(8, 'Password must be at least 8 characters').max(72),
});

const loginSchema = z.object({ email, password: z.string().min(1, 'Password is required').max(200) });

// Compared against when the account does not exist, so both cases take the same time.
const DUMMY_HASH = bcrypt.hashSync('no-such-account', 10);

const publicUser = (user: UserDoc) => ({
  id: user.id as string,
  name: user.name,
  email: user.email,
  isDemo: user.isDemo,
});

export const authRoutes = ({ env, tokens, cache }: Deps) => {
  const router = Router();

  // The frontend reaches these routes through its own origin (a rewrite), so the
  // cookie is first-party and can stay SameSite=Lax, which blocks cross-site POSTs.
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/v1/auth',
  };

  const startSession = (res: Response, user: UserDoc, status = 200) => {
    const id = user.id as string;
    res.cookie(COOKIE, tokens.signRefresh({ userId: id, version: user.tokenVersion }), {
      ...cookieOptions,
      maxAge: WEEK_MS,
    });
    res.status(status).json({
      success: true,
      data: {
        user: publicUser(user),
        accessToken: tokens.signAccess({ userId: id, email: user.email, isDemo: user.isDemo }),
      },
    });
  };

  /** The user named by a valid, unrevoked refresh cookie, or null. */
  const sessionUser = async (req: Request) => {
    try {
      const { userId, version } = tokens.verifyRefresh(req.cookies?.[COOKIE] ?? '');
      const user = await User.findById(userId);
      return user && user.tokenVersion === version ? user : null;
    } catch {
      return null;
    }
  };

  router.post(
    '/register',
    rateLimit(cache, { name: 'register', limit: 20, windowSeconds: 3600 }),
    async (req, res) => {
      const input = parse(registerSchema, req.body);
      const taken = new AppError(409, 'That email is already registered', 'email_taken');
      if (await User.exists({ email: input.email })) throw taken;

      let user: UserDoc;
      try {
        user = await User.create(input);
      } catch (error) {
        // Two simultaneous sign-ups can both pass the check; the unique index decides.
        if ((error as { code?: number }).code === 11000) throw taken;
        throw error;
      }

      await createBoard(user.id, 'My board');
      startSession(res, user, 201);
    }
  );

  router.post(
    '/login',
    // Keyed by address and account, to slow down password guessing.
    rateLimit(cache, {
      name: 'login',
      limit: 10,
      windowSeconds: 900,
      key: (req) => `${req.ip}:${String(req.body?.email ?? '').toLowerCase()}`,
    }),
    // A second limit per account alone holds even if an attacker changes address.
    rateLimit(cache, {
      name: 'login-account',
      limit: 30,
      windowSeconds: 900,
      key: (req) => String(req.body?.email ?? '').toLowerCase().slice(0, 200),
    }),
    async (req, res) => {
      const input = parse(loginSchema, req.body);
      const user = await User.findOne({ email: input.email }).select('+password');
      const matches = await bcrypt.compare(input.password, user?.password ?? DUMMY_HASH);
      if (!user || !matches) throw unauthorized('Incorrect email or password');
      startSession(res, user);
    }
  );

  router.post(
    '/demo',
    rateLimit(cache, { name: 'demo', limit: 30, windowSeconds: 3600 }),
    async (_req, res) => startSession(res, await createDemoUser(), 201)
  );

  router.post('/refresh', async (req, res) => {
    // A visitor who never signed in is not an error.
    if (!req.cookies?.[COOKIE]) {
      res.status(204).end();
      return;
    }
    const user = await sessionUser(req);
    if (!user) throw unauthorized();
    startSession(res, user);
  });

  router.post('/logout', async (req, res) => {
    const user = await sessionUser(req);
    // Bumping the version revokes every refresh token, including stolen copies.
    if (user) await User.updateOne({ _id: user._id }, { $inc: { tokenVersion: 1 } });
    res.clearCookie(COOKIE, cookieOptions);
    res.json({ success: true });
  });

  return router;
};
