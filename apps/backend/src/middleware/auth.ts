import type { Request, Response, NextFunction } from 'express';
import { unauthorized } from '../lib/errors';
import type { AccessPayload, Tokens } from '../services/tokens';

export interface AuthRequest extends Request {
  user?: AccessPayload;
}

export const authenticate =
  (tokens: Tokens) => (req: AuthRequest, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw unauthorized('No token provided');

    try {
      req.user = tokens.verifyAccess(header.slice(7));
    } catch {
      throw unauthorized('Invalid or expired token');
    }

    next();
  };

/** The signed-in user. Only call this behind `authenticate`. */
export const currentUser = (req: Request): AccessPayload => {
  const { user } = req as AuthRequest;
  if (!user) throw unauthorized();
  return user;
};
