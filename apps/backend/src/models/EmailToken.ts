import { Schema, model, Types } from 'mongoose';

/** A one-time link sent by email. Only the hash is stored, never the token itself. */
const emailTokenSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true, index: true },
    purpose: { type: String, enum: ['verify', 'reset'], required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

emailTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export type EmailPurpose = 'verify' | 'reset';

export const EmailToken = model('EmailToken', emailTokenSchema);
