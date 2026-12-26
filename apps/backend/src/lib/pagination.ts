/**
 * Lists are paged by position, not by page number: the cursor names the last record
 * seen, so new records arriving between requests cannot repeat or hide older ones.
 */
import { Types } from 'mongoose';
import { z } from 'zod';
import { badRequest } from './errors';

export const pageFields = (defaultLimit: number) => ({
  limit: z.coerce.number().int().min(1).max(100).default(defaultLimit),
  cursor: z.string().max(100).optional(),
});

/** The id settles the order of records created in the same millisecond. */
export const NEWEST_FIRST = { createdAt: -1, _id: -1 } as const;

interface Row {
  _id: unknown;
  get(path: string): unknown;
}

const encode = (row: Row) =>
  Buffer.from(`${(row.get('createdAt') as Date).getTime()}_${String(row._id)}`).toString('base64url');

/** The filter for everything after a cursor. Always combine it with the owner's filter. */
export const olderThan = (cursor?: string) => {
  if (!cursor) return {};
  const [time, id] = Buffer.from(cursor, 'base64url').toString().split('_');
  const at = new Date(Number(time));
  if (!time || Number.isNaN(at.getTime()) || !/^[a-f0-9]{24}$/i.test(id ?? '')) {
    throw badRequest('That page cursor is not valid');
  }
  return {
    createdAt: { $lte: at },
    $or: [{ createdAt: { $lt: at } }, { _id: { $lt: new Types.ObjectId(id) } }],
  };
};

/** Fetch one record more than the page holds; it says whether there is a next page. */
export const toPage = <T extends Row>(rows: T[], limit: number) => {
  const items = rows.slice(0, limit);
  const nextCursor = rows.length > limit ? encode(items[items.length - 1]) : null;
  return { items, nextCursor };
};
