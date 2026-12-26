import { Schema, model, Types } from 'mongoose';

export const INDEX_STATUSES = ['queued', 'fetching', 'embedding', 'ready', 'failed'] as const;
export type IndexStatus = (typeof INDEX_STATUSES)[number];

const repoIndexSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    owner: { type: String, required: true },
    repo: { type: String, required: true },
    branch: { type: String },
    /** Private code is only served while the owner can still read it on GitHub. */
    isPrivate: { type: Boolean, default: false },
    /** The exact commit that was indexed, so that citations link to unchanging lines. */
    commitSha: { type: String },
    description: { type: String, default: '' },
    status: { type: String, enum: INDEX_STATUSES, default: 'queued' },
    progress: { type: Number, default: 0 },
    /** Which attempt is running, or ran last. */
    attempts: { type: Number, default: 0 },
    /** "hybrid" when embeddings exist; "keyword" if the embedding API was unavailable. */
    mode: { type: String, enum: ['hybrid', 'keyword'], default: 'hybrid' },
    fileCount: { type: Number, default: 0 },
    /** Files taken from the previous index because they had not changed. */
    reusedFiles: { type: Number, default: 0 },
    chunkCount: { type: Number, default: 0 },
    embeddedCount: { type: Number, default: 0 },
    /** Set while indexing pauses for the embedding rate limit. */
    waiting: { type: Boolean, default: false },
    skippedFiles: { type: Number, default: 0 },
    error: { type: String },
    /** Raised to cancel a run: whatever started before it can no longer save anything. */
    generation: { type: Number, default: 0 },
    /** Set while a run replaces the stored chunks, when it must not be cancelled. */
    writing: { type: Boolean, default: false },
    expiresAt: { type: Date },
  },
  { timestamps: true }
);

repoIndexSchema.index({ userId: 1, owner: 1, repo: 1 }, { unique: true });
repoIndexSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const RepoIndex = model('RepoIndex', repoIndexSchema);
