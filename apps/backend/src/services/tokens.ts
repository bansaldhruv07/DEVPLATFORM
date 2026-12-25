import jwt, { SignOptions } from 'jsonwebtoken';
import type { Env } from '../config/env';

export interface AccessPayload {
  userId: string;
  email: string;
  isDemo: boolean;
}

export interface RefreshPayload {
  userId: string;
  /** Must match the user's current tokenVersion, so that sessions can be revoked. */
  version: number;
}

export type Tokens = ReturnType<typeof createTokens>;

export const createTokens = (env: Env) => {
  const sign = (payload: object, secret: string, expiresIn: string) =>
    jwt.sign(payload, secret, {
      algorithm: 'HS256',
      expiresIn: expiresIn as SignOptions['expiresIn'],
    });

  // Pinning the algorithm blocks tokens that try to choose a weaker one.
  const verify = <T>(token: string, secret: string): T =>
    jwt.verify(token, secret, { algorithms: ['HS256'] }) as T;

  return {
    signAccess: ({ userId, email, isDemo }: AccessPayload) =>
      sign({ userId, email, isDemo }, env.JWT_ACCESS_SECRET, env.JWT_ACCESS_EXPIRE),
    signRefresh: ({ userId, version }: RefreshPayload) =>
      sign({ userId, version }, env.JWT_REFRESH_SECRET, env.JWT_REFRESH_EXPIRE),
    verifyAccess: (token: string) => verify<AccessPayload>(token, env.JWT_ACCESS_SECRET),
    verifyRefresh: (token: string) => verify<RefreshPayload>(token, env.JWT_REFRESH_SECRET),
  };
};
