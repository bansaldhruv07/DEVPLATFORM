import jwt, { SignOptions } from 'jsonwebtoken';
import type { Env } from '../config/env';

export interface AccessPayload {
  userId: string;
  email: string;
  isDemo: boolean;
  /** The session this token belongs to. */
  sid?: string;
}

export interface RefreshPayload {
  userId: string;
  /** Must match the user's current tokenVersion, so that all sessions can be revoked at once. */
  version: number;
  sid: string;
  /** Makes every refresh token unique, so that a replaced one can be told apart. */
  jti: string;
}

export type Tokens = ReturnType<typeof createTokens>;

const ISSUER = 'devplatform';
const ACCESS_AUDIENCE = 'devplatform:api';
const REFRESH_AUDIENCE = 'devplatform:refresh';

export const createTokens = (env: Env) => {
  const sign = (payload: object, secret: string, expiresIn: string, audience: string) =>
    jwt.sign(payload, secret, {
      algorithm: 'HS256',
      expiresIn: expiresIn as SignOptions['expiresIn'],
      issuer: ISSUER,
      audience,
    });

  // Pinning the algorithm blocks tokens that try to choose a weaker one, and the
  // audience stops a token made for one purpose being used for another.
  const verify = <T>(token: string, secret: string, audience: string): T =>
    jwt.verify(token, secret, { algorithms: ['HS256'], issuer: ISSUER, audience }) as T;

  return {
    signAccess: ({ userId, email, isDemo, sid }: AccessPayload) =>
      sign({ userId, email, isDemo, sid }, env.JWT_ACCESS_SECRET, env.JWT_ACCESS_EXPIRE, ACCESS_AUDIENCE),
    signRefresh: ({ userId, version, sid, jti }: RefreshPayload) =>
      sign({ userId, version, sid, jti }, env.JWT_REFRESH_SECRET, env.JWT_REFRESH_EXPIRE, REFRESH_AUDIENCE),
    verifyAccess: (token: string) =>
      verify<AccessPayload>(token, env.JWT_ACCESS_SECRET, ACCESS_AUDIENCE),
    verifyRefresh: (token: string) =>
      verify<RefreshPayload>(token, env.JWT_REFRESH_SECRET, REFRESH_AUDIENCE),
  };
};
