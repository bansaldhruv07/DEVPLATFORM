import { Schema, model, Types } from 'mongoose';

const boardSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    ownerId: { type: Types.ObjectId, ref: 'User', required: true },
    /** Everyone allowed to read and change the board, including the owner. */
    memberIds: [{ type: Types.ObjectId, ref: 'User', index: true }],
    inviteCode: { type: String, required: true, unique: true },
    expiresAt: { type: Date },
  },
  { timestamps: true }
);

boardSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Board = model('Board', boardSchema);
