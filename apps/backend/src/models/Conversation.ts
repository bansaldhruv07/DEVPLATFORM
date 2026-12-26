import { Schema, model, Types } from 'mongoose';

export const MAX_EXCHANGES = 50;

const exchangeSchema = new Schema(
  {
    question: { type: String, required: true },
    answer: { type: String, default: '' },
    /** What was retrieved, as sent to the browser, so the evidence can be shown again. */
    retrieval: { type: Schema.Types.Mixed },
    model: { type: String },
    latencyMs: { type: Number },
    /** The reader stopped it before the end. */
    stopped: { type: Boolean, default: false },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

/** Questions and answers about one indexed repository, visible only to their author. */
const conversationSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    indexId: { type: Types.ObjectId, ref: 'RepoIndex', required: true },
    repository: { type: String, required: true },
    title: { type: String, required: true, maxlength: 120 },
    exchanges: [exchangeSchema],
    expiresAt: { type: Date },
  },
  { timestamps: true, minimize: false }
);

conversationSchema.index({ userId: 1, createdAt: -1, _id: -1 });
conversationSchema.index({ indexId: 1 });
conversationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Conversation = model('Conversation', conversationSchema);
