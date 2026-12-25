import { Schema, model, Types } from 'mongoose';

const reviewSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, maxlength: 300 },
    sourceUrl: { type: String },
    verdict: { type: String, enum: ['approve', 'comment', 'request_changes'], required: true },
    summary: { type: String, required: true },
    /** Findings and the diff they refer to. Their shape is validated before saving. */
    findings: { type: Schema.Types.Mixed, required: true },
    files: { type: Schema.Types.Mixed, required: true },
    stats: { type: Schema.Types.Mixed, required: true },
    model: { type: String },
    expiresAt: { type: Date },
  },
  { timestamps: true, minimize: false, suppressReservedKeysWarning: true }
);

reviewSchema.index({ userId: 1, createdAt: -1 });
reviewSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Review = model('Review', reviewSchema);
