import { INDEX_STATUSES, IndexStatus, RepoIndex } from '../models/RepoIndex';

export const BUSY_STATUSES: IndexStatus[] = INDEX_STATUSES.filter((s) => s !== 'ready' && s !== 'failed');

/**
 * Mark an index as queued, unless a job already has it. The check and the change are
 * one database operation, so of several simultaneous requests only one succeeds.
 * With `staleAfterMs`, a job that has been silent that long no longer counts.
 */
export const claimIndex = (
  indexId: unknown,
  { staleAfterMs, ...changes }: { staleAfterMs?: number; isPrivate?: boolean } = {}
) =>
  RepoIndex.findOneAndUpdate(
    {
      _id: indexId,
      $or: [
        { status: { $nin: BUSY_STATUSES } },
        ...(staleAfterMs ? [{ updatedAt: { $lt: new Date(Date.now() - staleAfterMs) } }] : []),
      ],
    },
    { $set: { ...changes, status: 'queued', progress: 0, writing: false }, $unset: { error: 1 } },
    { returnDocument: 'after' }
  );
