import { randomBytes } from 'node:crypto';
import type { Types } from 'mongoose';
import { Board } from '../models/Board';
import { Task, TASK_STATUSES } from '../models/Task';
import { notFound } from '../lib/errors';

export const newInviteCode = () => randomBytes(9).toString('base64url');

export const createBoard = (ownerId: string, name: string, expiresAt?: Date) =>
  Board.create({ name, ownerId, memberIds: [ownerId], inviteCode: newInviteCode(), expiresAt });

/**
 * The only way routes load a board. Membership is part of the query, and a stranger
 * gets "not found" so that board ids cannot be probed.
 */
export const requireBoard = async (boardId: string, userId: string) => {
  const board = await Board.findOne({ _id: boardId, memberIds: userId });
  if (!board) throw notFound('Board not found');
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
