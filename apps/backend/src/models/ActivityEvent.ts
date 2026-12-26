import { Schema, model, Types } from 'mongoose';

const RETENTION_SECONDS = 90 * 24 * 60 * 60;

export const EVENT_TYPES = [
  'project_created',
  'project_updated',
  'repository_linked',
  'member_joined',
  'member_left',
  'task_moved',
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

/**
 * Things that happened to a project and cannot be worked out from its records later,
 * such as a rename. Creating and completing tasks are not stored here: the feed reads
 * those from the tasks themselves.
 */
const activityEventSchema = new Schema(
  {
    boardId: { type: Types.ObjectId, ref: 'Board', required: true },
    actorId: { type: Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: EVENT_TYPES, required: true },
    /** What was affected, such as a repository or task name, as it was called then. */
    subject: { type: String, default: '', maxlength: 300 },
    expiresAt: { type: Date },
  },
  { timestamps: true }
);

activityEventSchema.index({ boardId: 1, createdAt: -1 });
activityEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: RETENTION_SECONDS });
activityEventSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const ActivityEvent = model('ActivityEvent', activityEventSchema);
