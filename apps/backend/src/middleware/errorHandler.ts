import type { Request, Response, NextFunction } from 'express';
import logger from '../config/logger';
import { AppError } from '../lib/errors';

export const errorHandler = (
  error: Error & { status?: number; type?: string },
  req: Request,
  res: Response,
  next: NextFunction
) => {
  if (res.headersSent) return next(error);

  if (error instanceof AppError) {
    res.status(error.status).json({ success: false, message: error.message, code: error.code });
    return;
  }

  // Errors raised by Express body parsing (bad JSON, payload too large).
  if (error.type && error.status && error.status < 500) {
    const message = error.status === 413 ? 'That input is too large' : 'Invalid request body';
    res.status(error.status).json({ success: false, message });
    return;
  }

  // Anything else is a bug: log the detail, but never send it to the client.
  logger.error('Unhandled error', {
    requestId: res.locals.requestId,
    path: req.originalUrl.split('?')[0],
    error: error.message,
    stack: error.stack,
  });

  res.status(500).json({
    success: false,
    message: 'Internal server error',
    requestId: res.locals.requestId,
  });
};
