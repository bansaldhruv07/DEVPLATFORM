import { Router, Request, Response, CookieOptions } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import type { Deps } from '../deps';
import logger from '../config/logger';
import { allowedOrigins } from '../config/env';
import { AppError, notFound, unauthorized } from '../lib/errors';
import { newPassword } from '../lib/password';
import { objectId, parse } from '../lib/validate';
import { authenticate, currentUser } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { User, UserDoc } from '../models/User';
import { sendVerification } from '../services/accountEmails';
import { createBoard } from '../services/boards';
import { createDemoUser } from '../services/demo';
import { createSessions } from '../services/sessions';
import { createVault } from '../services/crypto';
import { githubAuthRoutes } from './githubAuth';
import { recoveryRoutes } from './recovery';

const COOKIE = 'dp_refresh';
const DAY_MS = 24 * 60 * 60 * 1000;
const COOKIE_MAX_MS = 7 * DAY_MS;

const email = z.string().trim().toLowerCase().pipe(z.email('Enter a valid email address'));

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(50),
  email,
  password: newPassword,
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

export const authRoutes = (deps: Deps) => {
  const { env, tokens, cache, realtime, oauth, mailer } = deps;
  const router = Router();
  const sessions = createSessions(tokens, env.SESSION_MAX_DAYS * DAY_MS);
  // Password guessing must not become possible just because the counter is unavailable.
  const failClosed = env.NODE_ENV === 'production';

  // The frontend reaches these routes through its own origin (a rewrite), so the
  // cookie is first-party and can stay SameSite=Lax, which blocks cross-site POSTs.
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/api/v1/auth',
  };

  const setCookie = (res: Response, token: string, sessionEnds: Date) =>
    res.cookie(COOKIE, token, {
      ...cookieOptions,
      maxAge: Math.min(COOKIE_MAX_MS, sessionEnds.getTime() - Date.now()),
    });

  const send = (res: Response, user: UserDoc, sessionId: string, status = 200) =>
    res.status(status).json({
      success: true,
      data: {
        user: publicUser(user),
        accessToken: tokens.signAccess({
          userId: user.id,
          email: user.email,
          isDemo: user.isDemo,
          sid: sessionId,
        }),
      },
    });

  const signIn = async (req: Request, res: Response, user: UserDoc, status = 200) => {
    const session = await sessions.start(
      { userId: user.id, version: user.tokenVersion },
      req.get('user-agent') ?? ''
    );
    setCookie(res, session.refreshToken, session.expiresAt);
    send(res, user, session.sessionId, status);
  };

  /** What the refresh cookie claims, if it is genuine and has not been revoked. */
  const readCookie = async (req: Request) => {
    const token: string = req.cookies?.[COOKIE] ?? '';
    try {
      const claims = tokens.verifyRefresh(token);
      const user = await User.findById(claims.userId);
      return user && user.tokenVersion === claims.version ? { token, claims, user } : null;
    } catch {
      return null;
    }
  };

  // Lets the interface decide what to offer: GitHub, and anything that needs email.
  router.get('/providers', (_req, res) => {
    res.json({ success: true, data: { github: Boolean(oauth), email: Boolean(mailer) } });
  });

  router.use(recoveryRoutes(deps));

  if (oauth && env.TOKEN_ENCRYPTION_KEY) {
    router.use(
      '/github',
      rateLimit(cache, { name: 'github-auth', limit: 30, windowSeconds: 900, failClosed }),
      githubAuthRoutes(deps, {
        oauth,
        vault: createVault(env.TOKEN_ENCRYPTION_KEY),
        currentSession: async (req) => (await readCookie(req))?.user ?? null,
        signIn: async (req, res, user) => {
          const session = await sessions.start(
            { userId: user.id, version: user.tokenVersion },
            req.get('user-agent') ?? ''
          );
          setCookie(res, session.refreshToken, session.expiresAt);
        },
      })
    );
  }

  router.post(
    '/register',
    rateLimit(cache, { name: 'register', limit: 20, windowSeconds: 3600, failClosed }),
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
      // Not awaited: a slow or failing mail provider must not stop anyone signing up.
      if (mailer) {
        void sendVerification(mailer, allowedOrigins(env)[0], user).catch((error: Error) =>
          logger.warn('Could not send a confirmation email', { error: error.message })
        );
      }
      await signIn(req, res, user, 201);
    }
  );

  router.post(
    '/login',
    // Keyed by address and account, to slow down password guessing.
    rateLimit(cache, {
      name: 'login',
      limit: 10,
      windowSeconds: 900,
      failClosed,
      key: (req) => `${req.ip}:${String(req.body?.email ?? '').toLowerCase()}`,
    }),
    // A second limit per account alone holds even if an attacker changes address.
    rateLimit(cache, {
      name: 'login-account',
      limit: 30,
      windowSeconds: 900,
      failClosed,
      key: (req) => String(req.body?.email ?? '').toLowerCase().slice(0, 200),
    }),
    async (req, res) => {
      const input = parse(loginSchema, req.body);
      const user = await User.findOne({ email: input.email }).select('+password');
      const matches = await bcrypt.compare(input.password, user?.password ?? DUMMY_HASH);
      if (!user || !matches) throw unauthorized('Incorrect email or password');
      await signIn(req, res, user);
    }
  );

  router.post(
    '/demo',
    rateLimit(cache, { name: 'demo', limit: 30, windowSeconds: 3600, failClosed }),
    async (req, res) => signIn(req, res, await createDemoUser(), 201)
  );

  router.post('/refresh', async (req, res) => {
    // A visitor who never signed in is not an error.
    if (!req.cookies?.[COOKIE]) {
      res.status(204).end();
      return;
    }

    const found = await readCookie(req);
    const session =
      found &&
      (await sessions.rotate(
        { userId: found.user.id, version: found.user.tokenVersion },
        found.claims.sid,
        found.token
      ));
    if (!found || !session) {
      res.clearCookie(COOKIE, cookieOptions);
      throw unauthorized();
    }

    if (session.refreshToken) setCookie(res, session.refreshToken, session.expiresAt);
    send(res, found.user, session.sessionId);
  });

  router.post('/logout', async (req, res) => {
    const found = await readCookie(req);
    if (found) await sessions.end(found.claims.sid, found.user.id);
    res.clearCookie(COOKIE, cookieOptions);
    res.json({ success: true });
  });

  // ── Managing sessions (needs a signed-in user) ────────────────────────────
  const signedIn = authenticate(tokens);

  router.get('/sessions', signedIn, async (req, res) => {
    const { userId, sid } = currentUser(req);
    const list = await sessions.list(userId);
    res.json({
      success: true,
      data: list.map((s) => ({
        id: s.id as string,
        userAgent: s.userAgent,
        createdAt: s.get('createdAt'),
        lastUsedAt: s.lastUsedAt,
        current: s.id === sid,
      })),
    });
  });

  router.delete('/sessions/:sessionId', signedIn, async (req, res) => {
    const { userId } = currentUser(req);
    const result = await sessions.end(objectId(req.params.sessionId), userId);
    if (!result.deletedCount) throw notFound('Session not found');
    res.json({ success: true });
  });

  router.post('/logout-all', signedIn, async (req, res) => {
    const { userId } = currentUser(req);
    // Bumping the version also rejects any refresh token whose session row is missed.
    await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
    await sessions.endAll(userId);
    realtime.disconnectUser(userId);
    res.clearCookie(COOKIE, cookieOptions);
    res.json({ success: true });
  });

  return router;
};
