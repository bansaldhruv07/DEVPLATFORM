import { Schema, model, Types } from 'mongoose';

export const AI_FEATURES = [
  'ask', 'review', 'planner', 'explain', 'debug', 'summary', 'index', 'document', 'issue',
] as const;
export type AiFeature = (typeof AI_FEATURES)[number];

const RETENTION_SECONDS = 90 * 24 * 60 * 60;

/** One row per model call: the raw data behind the observability dashboard. */
const aiUsageSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    feature: { type: String, enum: AI_FEATURES, required: true },
    model: { type: String, default: 'unknown' },
    inputTokens: { type: Number, default: 0 },
    outputTokens: { type: Number, default: 0 },
    latencyMs: { type: Number, required: true },
    ok: { type: Boolean, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { suppressReservedKeysWarning: true }
);

aiUsageSchema.index({ userId: 1, createdAt: -1 });
aiUsageSchema.index({ createdAt: 1 }, { expireAfterSeconds: RETENTION_SECONDS });

export const AiUsage = model('AiUsage', aiUsageSchema);
