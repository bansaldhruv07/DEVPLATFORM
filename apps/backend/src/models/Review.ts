import { Schema, model, Types } from 'mongoose';
import { SEVERITIES } from '../review/reviewer';

export const CATEGORIES = ['bug', 'security', 'performance', 'reliability', 'maintainability'] as const;

const findingSchema = new Schema(
  {
    file: { type: String, required: true },
    line: { type: Number, required: true },
    severity: { type: String, enum: SEVERITIES, required: true },
    category: { type: String, enum: CATEGORIES, required: true },
    title: { type: String, required: true },
    explanation: { type: String, default: '' },
    suggestion: { type: String, default: '' },
  },
  { _id: false }
);

const lineSchema = new Schema(
  {
    type: { type: String, enum: ['add', 'del', 'context', 'hunk'], required: true },
    text: { type: String, default: '' },
    oldLine: { type: Number, default: null },
    newLine: { type: Number, default: null },
  },
  { _id: false }
);

const fileSchema = new Schema(
  {
    path: { type: String, required: true },
    lines: [lineSchema],
    additions: { type: Number, default: 0 },
    deletions: { type: Number, default: 0 },
  },
  { _id: false }
);

const statsSchema = new Schema(
  {
    files: Number,
    additions: Number,
    deletions: Number,
    skipped: [String],
    discarded: Number,
    latencyMs: Number,
    tokens: Number,
  },
  { _id: false }
);

const reviewSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, maxlength: 300 },
    sourceUrl: { type: String },
    verdict: { type: String, enum: ['approve', 'comment', 'request_changes'], required: true },
    summary: { type: String, required: true },
    findings: { type: [findingSchema], required: true },
    files: { type: [fileSchema], required: true },
    stats: { type: statsSchema, required: true },
    model: { type: String },
    expiresAt: { type: Date },
  },
  { timestamps: true, suppressReservedKeysWarning: true }
);

reviewSchema.index({ userId: 1, createdAt: -1, _id: -1 });
reviewSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Review = model('Review', reviewSchema);
