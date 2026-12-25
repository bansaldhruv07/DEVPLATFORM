import { randomBytes } from 'node:crypto';
import type { HydratedDocument, InferSchemaType, Types } from 'mongoose';
import { forbidden, notFound } from '../lib/errors';
import { Board } from '../models/Board';
import { Task, TASK_STATUSES } from '../models/Task';

export type BoardRole = 'owner' | 'editor' | 'viewer';
export type BoardDoc = HydratedDocument<InferSchemaType<(typeof Board)['schema']>>;

export const INVITE_DAYS = 7;
const RANK: Record<BoardRole, number> = { viewer: 1, editor: 2, owner: 3 };

export const newInviteCode = () => randomBytes(9).toString('base64url');
export const inviteExpiry = (days = INVITE_DAYS) => new Date(Date.now() + days * 86_400_000);

export const createBoard = (ownerId: string, name: string, expiresAt?: Date) =>
  Board.create({
    name,
    ownerId,
    memberIds: [ownerId],
    inviteCode: newInviteCode(),
    inviteExpiresAt: inviteExpiry(),
    expiresAt,
  });

export const roleOf = (board: BoardDoc, userId: string): BoardRole | null => {
  if (String(board.ownerId) === userId) return 'owner';
  if (!board.memberIds.some((id) => String(id) === userId)) return null;
  return board.viewerIds.some((id) => String(id) === userId) ? 'viewer' : 'editor';
};

/**
 * The only way routes load a board. Membership is part of the query, and a stranger
 * gets "not found" so that board ids cannot be probed. A member without enough
 * permission is told so, because they already know the board exists.
 */
export const requireBoard = async (boardId: string, userId: string, need: BoardRole = 'viewer') => {
  const board = await Board.findOne({ _id: boardId, memberIds: userId });
  const role = board && roleOf(board, userId);
  if (!board || !role) throw notFound('Board not found');

  if (RANK[role] < RANK[need]) {
    throw forbidden(
      need === 'owner'
        ? 'Only the board owner can do that'
        : 'You can view this board but not change it'
    );
  }
  return board;
};

type Id = Types.ObjectId | string;
type Status = (typeof TASK_STATUSES)[number];

export const nextOrder = async (boardId: Id, status: Status) => {
  const last = await Task.findOne({ boardId, status }).sort({ order: -1 }).select('order');
  return last ? last.order + 1 : 0;
};

const MIN_GAP = 1e-6;

/**
 * Repeatedly inserting between the same two cards halves the gap each time. When it
 * becomes too small, renumber the column. Returns the tasks that changed.
 */
export const rebalanceColumn = async (boardId: Id, status: Status) => {
  const tasks = await Task.find({ boardId, status }).sort({ order: 1, createdAt: 1 });
  const crowded = tasks.some((t, i) => i > 0 && t.order - tasks[i - 1].order < MIN_GAP);
  if (!crowded) return [];

  tasks.forEach((task, i) => (task.order = i));
  await Promise.all(tasks.map((task) => task.save()));
  return tasks;
};
