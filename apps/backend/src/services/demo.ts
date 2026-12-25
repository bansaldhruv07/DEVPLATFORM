import { randomBytes, randomUUID } from 'node:crypto';
import { Task } from '../models/Task';
import { User } from '../models/User';
import { createBoard } from './boards';

const LIFETIME_MS = 24 * 60 * 60 * 1000;
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 60 * 60 * 1000);

const SAMPLE_TASKS = [
  ['done', 'high', 'Rotate refresh tokens on every renewal', 'Revoke older sessions on logout.', 96, 30],
  ['done', 'medium', 'Add rate limits to authentication routes', 'Throttle by IP and email address.', 80, 52],
  ['review', 'high', 'Check board membership on every task route', 'A non-member must receive 404.', 50, 0],
  ['in-progress', 'medium', 'Stream answers over Server-Sent Events', 'Cancel the model call if the reader leaves.', 30, 0],
  ['in-progress', 'low', 'Show line numbers on cited sources', 'Link each citation to the indexed commit.', 26, 0],
  ['todo', 'high', 'Measure retrieval quality on a question set', 'Report recall@5 and mean reciprocal rank.', 12, 0],
  ['todo', 'medium', 'Move vector search into the database', 'Needed once repositories pass 10k chunks.', 8, 0],
  ['todo', 'low', 'Write a keyboard shortcut reference', '', 3, 0],
] as const;

/** A throwaway account with realistic data, so visitors can try the app in one click. */
export const createDemoUser = async () => {
  const expiresAt = new Date(Date.now() + LIFETIME_MS);
  const user = await User.create({
    name: 'Demo Developer',
    email: `demo-${randomUUID()}@demo.invalid`,
    password: randomBytes(24).toString('base64url'),
    isDemo: true,
    expiresAt,
  });

  const board = await createBoard(user.id, 'Launch sprint', expiresAt);

  await Task.insertMany(
    SAMPLE_TASKS.map(([status, priority, title, description, createdAgo, doneAgo], order) => ({
      boardId: board._id,
      createdBy: user._id,
      status,
      priority,
      title,
      description,
      order,
      expiresAt,
      createdAt: hoursAgo(createdAgo),
      completedAt: status === 'done' ? hoursAgo(doneAgo) : null,
    }))
  );

  return user;
};
