import { Schema, model, Types } from 'mongoose';

export const TASK_STATUSES = ['todo', 'in-progress', 'review', 'done'] as const;
export const TASK_PRIORITIES = ['low', 'medium', 'high'] as const;
export const TASK_ORIGINS = ['manual', 'planner', 'review'] as const;

const taskSchema = new Schema(
  {
    boardId: { type: Types.ObjectId, ref: 'Board', required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    status: { type: String, enum: TASK_STATUSES, default: 'todo' },
    priority: { type: String, enum: TASK_PRIORITIES, default: 'medium' },
    /**
     * Position inside a column. A number between two neighbours is always available,
     * so moving one card only writes one document.
     */
    order: { type: Number, required: true },
    assigneeId: { type: Types.ObjectId, ref: 'User', default: null },
    origin: { type: String, enum: TASK_ORIGINS, default: 'manual' },
    /** A calendar day, as YYYY-MM-DD: it means the same day in every time zone. */
    dueDate: { type: String, default: null },
    estimateHours: { type: Number, min: 0, max: 999 },
    files: [{ type: String, maxlength: 300 }],
    createdBy: { type: Types.ObjectId, ref: 'User', required: true },
    completedAt: { type: Date, default: null },
    expiresAt: { type: Date },
  },
  { timestamps: true }
);

taskSchema.index({ boardId: 1, status: 1, order: 1 });
taskSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Task = model('Task', taskSchema);
