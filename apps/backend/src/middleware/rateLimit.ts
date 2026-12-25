import type { Request, Response, NextFunction } from 'express';
import { AppError } from '../lib/errors';
import type { CacheStore } from '../services/cache';
import type { AuthRequest } from './auth';

interface Options {
  name: string;
  limit: number;
  windowSeconds: number;
  /** Defaults to the signed-in user, falling back to the client IP. */
  key?: (req: Request) => string | undefined;
  /** Refuse requests, rather than allow them, while the counter is unavailable. */
  failClosed?: boolean;
}

/** Fixed-window rate limiter backed by a shared counter. */
export const rateLimit =
  (cache: CacheStore, { name, limit, windowSeconds, key, failClosed }: Options) =>
  async (req: Request, res: Response, next: NextFunction) => {
    const identity = key?.(req) ?? (req as AuthRequest).user?.userId ?? req.ip ?? 'unknown';
    const window = Math.floor(Date.now() / (windowSeconds * 1000));
    const used = await cache.increment(`ratelimit:${name}:${identity}:${window}`, windowSeconds);

    if (used === null) {
      if (failClosed) {
        throw new AppError(503, 'This is temporarily unavailable. Please try again shortly.', 'limiter_down');
      }
      return next();
    }

    res.setHeader('X-RateLimit-Limit', limit);
    res.setHeader('X-RateLimit-Remaining', Math.max(0, limit - used));

    if (used > limit) {
      throw new AppError(429, 'Too many requests. Please wait a moment.', 'rate_limited');
    }

    next();
  };
