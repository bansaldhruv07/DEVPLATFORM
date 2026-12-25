import { Schema, model, Types } from 'mongoose';

/** A repository someone has connected to their workspace. */
const repositorySchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    owner: { type: String, required: true },
    repo: { type: String, required: true },
    description: { type: String, default: '' },
    language: { type: String, default: null },
    stars: { type: Number, default: 0 },
    isPrivate: { type: Boolean, default: false },
    defaultBranch: { type: String, required: true },
    /** The newest commit on the default branch at the last sync. */
    headSha: { type: String, required: true },
    pushedAt: { type: Date },
    syncedAt: { type: Date, required: true },
    expiresAt: { type: Date },
  },
  { timestamps: true }
);

repositorySchema.index({ userId: 1, owner: 1, repo: 1 }, { unique: true });
repositorySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Repository = model('Repository', repositorySchema);
