/** An error whose message is safe to show to the person calling the API. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string
  ) {
    super(message);
    this.name = 'AppError';
  }
}

/** The AI provider's rate limit. Daily limits are not worth waiting for. */
export class QuotaError extends AppError {
  constructor(
    public readonly retryAfterMs?: number,
    public readonly daily = false
  ) {
    super(
      429,
      daily
        ? 'The AI quota for today is used up. It resets tomorrow.'
        : 'The AI quota is used up for now. Try again in a minute.',
      'ai_quota'
    );
  }
}

export const badRequest = (message: string) => new AppError(400, message, 'bad_request');

export const unauthorized = (message = 'Please sign in again') =>
  new AppError(401, message, 'unauthorized');

export const forbidden = (message = 'You do not have access to this') =>
  new AppError(403, message, 'forbidden');

export const notFound = (message = 'Not found') => new AppError(404, message, 'not_found');
