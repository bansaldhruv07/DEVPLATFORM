import type { Types } from 'mongoose';
import logger from '../config/logger';
import { ActivityEvent, EventType } from '../models/ActivityEvent';

/** Note something that happened on a project. Never fails the request that caused it. */
export const recordEvent = async (
  board: { _id: Types.ObjectId; expiresAt?: Date | null },
  actorId: string,
  type: EventType,
  subject = ''
) => {
  try {
    await ActivityEvent.create({
      boardId: board._id,
      actorId,
      type,
      subject: subject.slice(0, 300),
      expiresAt: board.expiresAt ?? undefined,
    });
  } catch (error) {
    logger.warn('Could not record a project event', { error: (error as Error).message });
  }
};
