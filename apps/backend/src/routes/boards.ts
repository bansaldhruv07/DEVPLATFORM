import { Router, Request } from 'express';
import { z } from 'zod';
import type { Deps } from '../deps';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { objectId, parse } from '../lib/validate';
import { authenticate, currentUser } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { Board } from '../models/Board';
import { Task, TASK_ORIGINS, TASK_PRIORITIES, TASK_STATUSES } from '../models/Task';
import { User } from '../models/User';
import {
  BoardDoc,
  createBoard,
  inviteExpiry,
  newInviteCode,
  nextOrder,
  rebalanceColumn,
  requireBoard,
  roleOf,
} from '../services/boards';
import { notify } from '../services/notifications';

const MAX_TASKS_PER_BOARD = 500;

// Strict objects: unknown fields such as boardId or createdBy are rejected outright.
const taskFields = {
  title: z.string().trim().min(1, 'A title is required').max(200),
  description: z.string().trim().max(2000),
  priority: z.enum(TASK_PRIORITIES),
  status: z.enum(TASK_STATUSES),
  estimateHours: z.number().min(0).max(999),
  files: z.array(z.string().max(300)).max(20),
};

const newTask = z.strictObject({
  title: taskFields.title,
  description: taskFields.description.optional(),
  priority: taskFields.priority.optional(),
  status: taskFields.status.optional(),
  estimateHours: taskFields.estimateHours.optional(),
  files: taskFields.files.optional(),
});

const bulkSchema = z.strictObject({
  origin: z.enum(TASK_ORIGINS).default('manual'),
  tasks: z.array(newTask).min(1).max(20),
});

const patchSchema = z
  .strictObject({
    title: taskFields.title,
    description: taskFields.description,
    priority: taskFields.priority,
    status: taskFields.status,
    order: z.number().finite(),
    assigneeId: z.string().regex(/^[a-f0-9]{24}$/i).nullable(),
  })
  .partial();

const nameSchema = z.strictObject({ name: z.string().trim().min(1).max(60) });
const memberRole = z.enum(['editor', 'viewer']);
const inviteSchema = z.strictObject({
  role: memberRole.default('editor'),
  expiresInDays: z.number().int().min(1).max(30).default(7),
});

export const boardRoutes = ({ tokens, cache, realtime }: Deps) => {
  const router = Router();
  router.use(authenticate(tokens));
  router.use(rateLimit(cache, { name: 'boards', limit: 300, windowSeconds: 60 }));

  const socketId = (req: Request) => req.get('x-socket-id') || undefined;

  const summary = (board: BoardDoc, userId: string) => {
    const role = roleOf(board, userId)!;
    return {
      id: board.id as string,
      name: board.name,
      role,
      memberCount: board.memberIds.length,
      isOwner: role === 'owner',
      // Only the owner can hand out access, so only the owner sees the code.
      invite:
        role === 'owner' && board.inviteExpiresAt && board.inviteExpiresAt.getTime() > Date.now()
          ? { code: board.inviteCode, role: board.inviteRole, expiresAt: board.inviteExpiresAt }
          : null,
    };
  };

  const addTasks = async (
    board: BoardDoc,
    userId: string,
    inputs: z.infer<typeof newTask>[],
    origin: (typeof TASK_ORIGINS)[number]
  ) => {
    const existing = await Task.countDocuments({ boardId: board._id });
    if (existing + inputs.length > MAX_TASKS_PER_BOARD) {
      throw badRequest(`A board can hold at most ${MAX_TASKS_PER_BOARD} tasks`);
    }

    const created = [];
    // One at a time, so that each task takes the next position in its column.
    for (const input of inputs) {
      const status = input.status ?? 'todo';
      created.push(
        await Task.create({
          ...input,
          status,
          origin,
          boardId: board._id,
          createdBy: userId,
          order: await nextOrder(board._id, status),
          completedAt: status === 'done' ? new Date() : null,
          expiresAt: board.expiresAt,
        })
      );
    }
    return created;
  };

  // ── Boards ────────────────────────────────────────────────────────────────
  router.get('/boards', async (req, res) => {
    const { userId } = currentUser(req);
    let boards = await Board.find({ memberIds: userId }).sort({ createdAt: 1 });
    if (boards.length === 0) boards = [await createBoard(userId, 'My board')];
    res.json({ success: true, data: boards.map((board) => summary(board, userId)) });
  });

  router.post('/boards', async (req, res) => {
    const user = currentUser(req);
    const { name } = parse(nameSchema, req.body);
    if ((await Board.countDocuments({ ownerId: user.userId })) >= 10) {
      throw badRequest('You can own at most 10 boards');
    }
    const owner = await User.findById(user.userId).select('expiresAt');
    const board = await createBoard(user.userId, name, owner?.expiresAt ?? undefined);
    res.status(201).json({ success: true, data: summary(board, user.userId) });
  });

  router.post(
    '/boards/join',
    rateLimit(cache, { name: 'join', limit: 20, windowSeconds: 900 }),
    async (req, res) => {
      const { userId } = currentUser(req);
      const { code } = parse(z.object({ code: z.string().min(8).max(40) }), req.body);
      const board = await Board.findOne({ inviteCode: code, inviteExpiresAt: { $gt: new Date() } });
      if (!board) throw notFound('That invite link is not valid or has expired');

      // Opening an invite again never changes the role someone already has.
      if (!roleOf(board, userId)) {
        await Board.updateOne(
          { _id: board._id },
          {
            $addToSet: {
              memberIds: userId,
              ...(board.inviteRole === 'viewer' ? { viewerIds: userId } : {}),
            },
          }
        );
      }
      const joined = await requireBoard(board.id, userId);
      if (!roleOf(board, userId)) {
        const person = await User.findById(userId).select('name');
        await notify(
          String(board.ownerId),
          {
            title: `${person?.name ?? 'Someone'} joined “${board.name}”`,
            body: `They can ${board.inviteRole === 'viewer' ? 'view' : 'edit'} it.`,
            link: `/dashboard/kanban?board=${board.id}`,
          },
          realtime
        );
      }
      res.json({ success: true, data: summary(joined, userId) });
    }
  );

  router.get('/boards/:boardId', async (req, res) => {
    const { userId } = currentUser(req);
    const board = await requireBoard(objectId(req.params.boardId), userId);
    const [tasks, users] = await Promise.all([
      Task.find({ boardId: board._id }).sort({ order: 1, createdAt: 1 }),
      User.find({ _id: { $in: board.memberIds } }).select('name'),
    ]);

    res.json({
      success: true,
      data: {
        board: summary(board, userId),
        members: users.map((u) => ({ userId: u.id, name: u.name, role: roleOf(board, u.id) })),
        tasks,
      },
    });
  });

  router.patch('/boards/:boardId', async (req, res) => {
    const { userId } = currentUser(req);
    const board = await requireBoard(objectId(req.params.boardId), userId, 'owner');
    board.name = parse(nameSchema, req.body).name;
    await board.save();
    res.json({ success: true, data: summary(board, userId) });
  });

  router.delete('/boards/:boardId', async (req, res) => {
    const { userId } = currentUser(req);
    const board = await requireBoard(objectId(req.params.boardId), userId, 'owner');
    await Task.deleteMany({ boardId: board._id });
    await board.deleteOne();
    realtime.closeBoard(board.id);
    res.json({ success: true });
  });

  // ── Access ────────────────────────────────────────────────────────────────
  router.post('/boards/:boardId/invite', async (req, res) => {
    const { userId } = currentUser(req);
    const board = await requireBoard(objectId(req.params.boardId), userId, 'owner');
    const { role, expiresInDays } = parse(inviteSchema, req.body);
    // A new code each time, so that older links stop working.
    board.set({
      inviteCode: newInviteCode(),
      inviteRole: role,
      inviteExpiresAt: inviteExpiry(expiresInDays),
    });
    await board.save();
    res.status(201).json({ success: true, data: summary(board, userId) });
  });

  router.delete('/boards/:boardId/invite', async (req, res) => {
    const { userId } = currentUser(req);
    const board = await requireBoard(objectId(req.params.boardId), userId, 'owner');
    board.set({ inviteCode: newInviteCode(), inviteExpiresAt: new Date() });
    await board.save();
    res.json({ success: true, data: summary(board, userId) });
  });

  router.patch('/boards/:boardId/members/:memberId', async (req, res) => {
    const { userId } = currentUser(req);
    const board = await requireBoard(objectId(req.params.boardId), userId, 'owner');
    const memberId = objectId(req.params.memberId);
    const { role } = parse(z.strictObject({ role: memberRole }), req.body);

    const current = roleOf(board, memberId);
    if (!current) throw notFound('That person is not a member');
    if (current === 'owner') throw badRequest('The owner’s role cannot be changed');

    await Board.updateOne(
      { _id: board._id },
      role === 'viewer' ? { $addToSet: { viewerIds: memberId } } : { $pull: { viewerIds: memberId } }
    );
    // Rejoining the live room picks up the new permission.
    realtime.removeFromBoard(board.id, memberId);
    res.json({ success: true });
  });

  router.delete('/boards/:boardId/members/:memberId', async (req, res) => {
    const { userId } = currentUser(req);
    const board = await requireBoard(objectId(req.params.boardId), userId);
    const memberId = objectId(req.params.memberId);

    // The owner can remove anyone; everyone else can only leave.
    if (memberId !== userId && roleOf(board, userId) !== 'owner') {
      throw forbidden('Only the board owner can remove other people');
    }
    if (!roleOf(board, memberId)) throw notFound('That person is not a member');
    if (roleOf(board, memberId) === 'owner') {
      throw badRequest('The owner cannot leave. Delete the board instead.');
    }

    await Board.updateOne({ _id: board._id }, { $pull: { memberIds: memberId, viewerIds: memberId } });
    await Task.updateMany({ boardId: board._id, assigneeId: memberId }, { assigneeId: null });
    realtime.removeFromBoard(board.id, memberId);
    res.json({ success: true });
  });

  // ── Tasks ─────────────────────────────────────────────────────────────────
  router.post('/boards/:boardId/tasks', async (req, res) => {
    const { userId } = currentUser(req);
    const board = await requireBoard(objectId(req.params.boardId), userId, 'editor');
    const [task] = await addTasks(board, userId, [parse(newTask, req.body)], 'manual');
    realtime.toBoard(board.id, 'task:upsert', task, socketId(req));
    res.status(201).json({ success: true, data: task });
  });

  router.post('/boards/:boardId/tasks/bulk', async (req, res) => {
    const { userId } = currentUser(req);
    const board = await requireBoard(objectId(req.params.boardId), userId, 'editor');
    const { tasks, origin } = parse(bulkSchema, req.body);
    const created = await addTasks(board, userId, tasks, origin);
    created.forEach((task) => realtime.toBoard(board.id, 'task:upsert', task, socketId(req)));
    res.status(201).json({ success: true, data: created });
  });

  /** Load a task only if the caller may change its board. */
  const requireTask = async (taskId: string, userId: string) => {
    const task = await Task.findById(taskId);
    if (!task) throw notFound('Task not found');
    const board = await requireBoard(String(task.boardId), userId, 'editor');
    return { task, board };
  };

  router.patch('/tasks/:taskId', async (req, res) => {
    const { userId } = currentUser(req);
    const { task, board } = await requireTask(objectId(req.params.taskId), userId);
    const changes = parse(patchSchema, req.body);

    if (changes.assigneeId && !board.memberIds.some((id) => String(id) === changes.assigneeId)) {
      throw badRequest('The assignee must be a member of this board');
    }

    const status = changes.status ?? task.status;
    if (status !== task.status) {
      if (changes.order === undefined) changes.order = await nextOrder(board._id, status);
      task.completedAt = status === 'done' ? new Date() : null;
    }

    task.set(changes);
    await task.save();

    const renumbered = changes.order === undefined ? [] : await rebalanceColumn(board._id, status);
    const current = renumbered.find((t) => t.id === task.id) ?? task;
    for (const changed of renumbered.length ? renumbered : [task]) {
      realtime.toBoard(board.id, 'task:upsert', changed, socketId(req));
    }

    res.json({ success: true, data: current, meta: { renumbered } });
  });

  router.delete('/tasks/:taskId', async (req, res) => {
    const { userId } = currentUser(req);
    const { task, board } = await requireTask(objectId(req.params.taskId), userId);
    await task.deleteOne();
    realtime.toBoard(board.id, 'task:removed', { taskId: task.id }, socketId(req));
    res.json({ success: true });
  });

  return router;
};
