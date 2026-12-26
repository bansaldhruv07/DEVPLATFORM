import { randomBytes } from 'node:crypto';
import { Router, Request, Response, CookieOptions } from 'express';
import jwt from 'jsonwebtoken';
import { allowedOrigins } from '../config/env';
import logger from '../config/logger';
import type { Deps } from '../deps';
import { User, UserDoc } from '../models/User';
import { createBoard } from '../services/boards';
import { saveTokens } from '../services/githubAccess';
import type { Vault } from '../services/crypto';
import type { GitHubOAuth } from '../services/githubOAuth';

const STATE_COOKIE = 'dp_oauth';
const STATE_SECONDS = 600;

interface State {
  nonce: string;
  /** Set when an already signed-in person is connecting GitHub to their account. */
  userId?: string;
}

interface Options {
  oauth: GitHubOAuth;
  vault: Vault;
  /** The signed-in user named by the refresh cookie, without rotating it. */
  currentSession: (req: Request) => Promise<UserDoc | null>;
  signIn: (req: Request, res: Response, user: UserDoc) => Promise<void>;
}

/**
 * GitHub sign-in. The whole flow runs as ordinary page navigations through the web
 * origin, so both cookies are first-party.
 */
export const githubAuthRoutes = ({ env }: Deps, { oauth, vault, currentSession, signIn }: Options) => {
  const router = Router();
  const site = allowedOrigins(env)[0];
  const redirectUri = `${site}/api/v1/auth/github/callback`;
  const cookie: CookieOptions = {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: 'lax', // Sent on the top-level redirect back from GitHub.
    path: '/api/v1/auth',
  };

  const back = (res: Response, path: string) => res.redirect(302, `${site}${path}`);
  const failure = (res: Response, linking: boolean, reason: string) =>
    back(res, `${linking ? '/dashboard/settings' : '/login'}?github=${reason}`);

  router.get('/start', async (req, res) => {
    const linking = req.query.link === '1';
    const user = linking ? await currentSession(req) : null;
    if (linking && (!user || user.isDemo)) return back(res, '/login');

    const state: State = { nonce: randomBytes(16).toString('base64url'), userId: user?.id };
    const signed = jwt.sign(state, env.JWT_REFRESH_SECRET, {
      expiresIn: STATE_SECONDS,
      audience: 'devplatform:oauth',
    });
    res.cookie(STATE_COOKIE, signed, { ...cookie, maxAge: STATE_SECONDS * 1000 });
    res.redirect(302, oauth.authorizeUrl(state.nonce, redirectUri));
  });

  router.get('/callback', async (req, res) => {
    let state: State | null = null;
    try {
      state = jwt.verify(req.cookies?.[STATE_COOKIE] ?? '', env.JWT_REFRESH_SECRET, {
        algorithms: ['HS256'],
        audience: 'devplatform:oauth',
      }) as State;
    } catch {
      state = null;
    }
    res.clearCookie(STATE_COOKIE, cookie);

    // The state ties this response to the browser that started it (CSRF protection).
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    if (!state || !code || req.query.state !== state.nonce) {
      return failure(res, Boolean(state?.userId), 'expired');
    }

    const linking = Boolean(state.userId);
    try {
      const tokens = await oauth.exchange(code, redirectUri);
      const profile = await oauth.profile(tokens.accessToken);
      const owner = await User.findOne({ 'github.id': profile.id });
      const identity = { 'github.id': profile.id, 'github.login': profile.login };

      if (state.userId) {
        if (owner && owner.id !== state.userId) return failure(res, true, 'in_use');
        await User.updateOne({ _id: state.userId }, identity);
        await saveTokens(state.userId, vault, tokens);
        return back(res, '/dashboard/settings?github=connected');
      }

      let user = owner;
      if (!user) {
        if (!profile.email) return failure(res, false, 'no_email');
        // Accounts are never joined by email alone: we do not verify addresses at
        // sign-up, so someone could have registered with another person's address.
        if (await User.exists({ email: profile.email.toLowerCase() })) {
          return failure(res, false, 'email_taken');
        }
        user = await User.create({
          name: (profile.name || profile.login).slice(0, 50).padEnd(2, '_'),
          email: profile.email,
          password: randomBytes(32).toString('base64url'),
          hasPassword: false,
          emailVerified: true, // GitHub only hands over an address it has verified.
          github: { id: profile.id, login: profile.login },
        });
        await createBoard(user.id, 'My board');
      }

      await saveTokens(user.id, vault, tokens);
      await signIn(req, res, user);
      return back(res, '/dashboard');
    } catch (error) {
      logger.warn('GitHub sign-in failed', { error: (error as Error).message });
      return failure(res, linking, 'failed');
    }
  });

  return router;
};
