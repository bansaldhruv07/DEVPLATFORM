import { Schema, model, Types } from 'mongoose';

export const ANALYSIS_KINDS = ['readme', 'architecture', 'api', 'issue'] as const;
export type AnalysisKind = (typeof ANALYSIS_KINDS)[number];

/** A generated document or issue analysis, kept so it can be read again. */
const analysisSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    indexId: { type: Types.ObjectId, ref: 'RepoIndex', required: true },
    repository: { type: String, required: true },
    commitSha: { type: String },
    kind: { type: String, enum: ANALYSIS_KINDS, required: true },
    title: { type: String, required: true, maxlength: 300 },
    /** Markdown for documents. */
    content: { type: String, default: '' },
    /** Structured result for issues. */
    issue: {
      type: new Schema(
        {
          likelyCause: String,
          confidence: { type: String, enum: ['low', 'medium', 'high'] },
          files: [{ _id: false, path: String, reason: String }],
          steps: [String],
          risks: [String],
          url: String,
        },
        { _id: false }
      ),
    },
    sources: [{ _id: false, path: String, startLine: Number, endLine: Number }],
    model: { type: String },
    expiresAt: { type: Date },
  },
  { timestamps: true, suppressReservedKeysWarning: true }
);

analysisSchema.index({ userId: 1, createdAt: -1, _id: -1 });
analysisSchema.index({ indexId: 1 });
analysisSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Analysis = model('Analysis', analysisSchema);
