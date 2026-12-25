import type { Request, Response } from 'express';
import logger from '../config/logger';
import { AppError } from './errors';

export interface SseStream {
  send: (event: string, data: unknown) => void;
  /** Aborts when the browser disconnects, so we stop paying for tokens. */
  signal: AbortSignal;
}

/**
 * Run a handler that streams Server-Sent Events.
 * Headers are only sent here, after validation and quota checks have passed,
 * so those failures are still ordinary JSON responses with a status code.
 */
export const streamEvents = async (
  req: Request,
  res: Response,
  handler: (stream: SseStream) => Promise<void>
): Promise<void> => {
  const abort = new AbortController();
  res.on('close', () => abort.abort());

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();

  const send = (event: string, data: unknown) => {
    if (res.writableEnded || abort.signal.aborted) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    await handler({ send, signal: abort.signal });
  } catch (error) {
    if (!abort.signal.aborted) {
      logger.error('Stream failed', { url: req.originalUrl, error: (error as Error).message });
      send('error', {
        message: error instanceof AppError ? error.message : 'Something went wrong',
      });
    }
  } finally {
    res.end();
  }
};
