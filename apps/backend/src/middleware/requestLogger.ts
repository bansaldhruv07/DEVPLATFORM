import { randomUUID } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import logger from '../config/logger';

/** Log one line per request, tagged with an id that is also returned to the client. */
export const requestLogger = (req: Request, res: Response, next: NextFunction) => {
  const requestId = randomUUID();
  const startedAt = Date.now();
  res.locals.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  res.on('finish', () => {
    if (req.originalUrl === '/health' || req.originalUrl === '/ready') return;
    logger[res.statusCode >= 500 ? 'error' : 'info']('request', {
      requestId,
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      ip: req.ip,
      durationMs: Date.now() - startedAt,
    });
  });

  next();
};
