import { Schema, model, Types } from 'mongoose';

const chunkSchema = new Schema({
  indexId: { type: Types.ObjectId, ref: 'RepoIndex', required: true, index: true },
  path: { type: String, required: true },
  language: { type: String, required: true },
  startLine: { type: Number, required: true },
  endLine: { type: Number, required: true },
  content: { type: String, required: true },
  /** Unit-length vector. Empty when the index is keyword-only. */
  embedding: { type: [Number], default: [] },
  /** Hash of the embedding model and input, used to reuse vectors when re-indexing. */
  hash: { type: String, required: true, index: true },
  /** Git's hash of the whole file. An unchanged one means nothing to download. */
  blob: { type: String },
  expiresAt: { type: Date },
});

chunkSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Chunk = model('Chunk', chunkSchema);
