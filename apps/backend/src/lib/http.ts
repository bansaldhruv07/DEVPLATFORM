import type { Response } from 'express';

/**
 * Call at the start of a slow handler. The returned function says whether the person
 * has gone before an answer could be sent.
 */
export const watchForLeaving = (res: Response) => {
  let gone = false;
  res.once('close', () => {
    gone = !res.writableFinished;
  });
  return () => gone;
};
