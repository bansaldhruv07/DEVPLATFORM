import type { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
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
    const tooLarge = error.status === 413;
    res.status(error.status).json({
      success: false,
      message: tooLarge ? 'That input is too large' : 'Invalid request body',
      code: tooLarge ? 'payload_too_large' : 'invalid_body',
    });
    return;
  }

  // The database refusing a write is usually the caller's doing, not a server fault.
  if ((error as { code?: unknown }).code === 11000) {
    res.status(409).json({ success: false, message: 'That already exists', code: 'duplicate' });
    return;
  }
  if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) {
    logger.warn('Invalid data reached the database', { requestId: res.locals.requestId, error: error.message });
    res.status(400).json({ success: false, message: 'The input is not valid', code: 'bad_request' });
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
    code: 'internal',
    requestId: res.locals.requestId,
  });
};
