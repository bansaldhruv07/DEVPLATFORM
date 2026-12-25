import { Schema, model, Types } from 'mongoose';

/** One signed-in device. Only hashes of refresh tokens are stored, never the tokens. */
const sessionSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true },
    /** The token that was just replaced, accepted briefly so that two open tabs do not collide. */
    previousHash: { type: String },
    rotatedAt: { type: Date },
    userAgent: { type: String, default: '' },
    lastUsedAt: { type: Date, required: true },
    /** The absolute end of the session. Using it does not extend this. */
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Session = model('Session', sessionSchema);
