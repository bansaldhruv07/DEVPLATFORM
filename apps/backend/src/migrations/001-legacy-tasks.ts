import { Types } from 'mongoose';
import { Board } from '../models/Board';
import { Task } from '../models/Task';
import { User } from '../models/User';
import { createBoard, nextOrder } from '../services/boards';
import type { Migration } from './runner';

/**
 * The first version kept every task on one shared board called "default-board" and
 * stored ids as strings. Move each such task to its creator's own board, so it can be
 * seen again. Tasks whose creator no longer exists are left where they are.
 */
export const legacyTasks: Migration = {
  name: '001-legacy-tasks',
  async run(apply) {
    // Read through the raw collection: the current schema cannot load these documents.
    const legacy = await Task.collection.find({ boardId: { $type: 'string' } }).toArray();
    let changed = 0;
    let skipped = 0;

    for (const task of legacy) {
      const creator = String(task.createdBy ?? '');
      if (!Types.ObjectId.isValid(creator) || !(await User.exists({ _id: creator }))) {
        skipped++;
        continue;
      }
      changed++;
      if (!apply) continue;

      const board =
        (await Board.findOne({ ownerId: creator }).sort({ createdAt: 1 })) ??
        (await createBoard(creator, 'My board'));

      const status = task.status ?? 'todo';
      await Task.collection.updateOne(
        { _id: task._id },
        {
          $set: {
            boardId: board._id,
            createdBy: new Types.ObjectId(creator),
            assigneeId: null,
            origin: 'manual',
            order: await nextOrder(board._id, status),
            files: [],
            completedAt: status === 'done' ? (task.updatedAt ?? new Date()) : null,
          },
          $unset: { assignee: '' },
        }
      );
    }

    return { found: legacy.length, changed, skipped };
  },
};
