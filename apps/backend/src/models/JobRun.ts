import { Schema, model, Types } from 'mongoose';

export const JOB_STATUSES = ['queued', 'running', 'retrying', 'succeeded', 'failed', 'cancelled'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

const RETENTION_SECONDS = 30 * 24 * 60 * 60;

/** The history of one background job: what happened, how often and how long it took. */
const jobRunSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    indexId: { type: Types.ObjectId, ref: 'RepoIndex', required: true },
    repository: { type: String, required: true },
    trigger: { type: String, enum: ['manual', 'retry'], default: 'manual' },
    status: { type: String, enum: JOB_STATUSES, default: 'queued' },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, required: true },
    startedAt: { type: Date },
    finishedAt: { type: Date },
    durationMs: { type: Number },
    error: { type: String },
    result: {
      type: new Schema({ files: Number, chunks: Number, reusedFiles: Number }, { _id: false }),
    },
    log: [
      {
        _id: false,
        at: Date,
        level: { type: String, enum: ['info', 'warn', 'error'] },
        message: String,
      },
    ],
  },
  { timestamps: true }
);

jobRunSchema.index({ userId: 1, createdAt: -1, _id: -1 });
jobRunSchema.index({ indexId: 1 });
jobRunSchema.index({ createdAt: 1 }, { expireAfterSeconds: RETENTION_SECONDS });

export const JobRun = model('JobRun', jobRunSchema);
