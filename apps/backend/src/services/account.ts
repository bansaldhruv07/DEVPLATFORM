import { ActivityEvent } from '../models/ActivityEvent';
import { AiUsage } from '../models/AiUsage';
import { Analysis } from '../models/Analysis';
import { Board } from '../models/Board';
import { Chunk } from '../models/Chunk';
import { Conversation } from '../models/Conversation';
import { EmailToken } from '../models/EmailToken';
import { JobRun } from '../models/JobRun';
import { Notification } from '../models/Notification';
import { RepoIndex } from '../models/RepoIndex';
import { Repository } from '../models/Repository';
import { Review } from '../models/Review';
import { Session } from '../models/Session';
import { Task } from '../models/Task';
import { User } from '../models/User';

/**
 * Remove a person and what is theirs. A board other people use is handed to one of
 * them instead of being destroyed. The account itself goes last, so that if something
 * fails partway, the owner can simply run the deletion again.
 */
export const deleteAccount = async (userId: string) => {
  const owned = await Board.find({ ownerId: userId });
  const closed: string[] = [];
  let transferred = 0;

  for (const board of owned) {
    const others = board.memberIds.filter((id) => String(id) !== userId);
    const viewers = new Set(board.viewerIds.map(String));
    // Prefer someone who could already edit.
    const heir = others.find((id) => !viewers.has(String(id))) ?? others[0];

    if (heir) {
      await Board.updateOne(
        { _id: board._id },
        { ownerId: heir, $pull: { memberIds: userId, viewerIds: { $in: [userId, heir] } } }
      );
      transferred++;
    } else {
      await Task.deleteMany({ boardId: board._id });
      await ActivityEvent.deleteMany({ boardId: board._id });
      await board.deleteOne();
      closed.push(String(board._id));
    }
  }

  await Board.updateMany({ memberIds: userId }, { $pull: { memberIds: userId, viewerIds: userId } });
  await Task.updateMany({ assigneeId: userId }, { assigneeId: null });

  const indexes = await RepoIndex.find({ userId }).select('_id');
  await Chunk.deleteMany({ indexId: { $in: indexes.map((i) => i._id) } });
  await Promise.all([
    RepoIndex.deleteMany({ userId }),
    Analysis.deleteMany({ userId }),
    Conversation.deleteMany({ userId }),
    JobRun.deleteMany({ userId }),
    Notification.deleteMany({ userId }),
    Repository.deleteMany({ userId }),
    Review.deleteMany({ userId }),
    AiUsage.deleteMany({ userId }),
    Session.deleteMany({ userId }),
    EmailToken.deleteMany({ userId }),
  ]);
  await User.deleteOne({ _id: userId });

  return { boardsDeleted: closed.length, boardsTransferred: transferred, closedBoardIds: closed };
};
