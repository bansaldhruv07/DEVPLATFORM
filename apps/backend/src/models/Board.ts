import { Schema, model, Types } from 'mongoose';

const boardSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, trim: true, maxlength: 500, default: '' },
    /** Public GitHub repositories the project is about, by name. */
    repositories: [{ _id: false, owner: { type: String, required: true }, repo: { type: String, required: true } }],
    ownerId: { type: Types.ObjectId, ref: 'User', required: true },
    /** Everyone allowed to see the board, including the owner. */
    memberIds: [{ type: Types.ObjectId, ref: 'User', index: true }],
    /** The members who may look but not change anything. Other members are editors. */
    viewerIds: [{ type: Types.ObjectId, ref: 'User' }],
    inviteCode: { type: String, required: true, unique: true },
    /** What someone joining with the current code becomes. */
    inviteRole: { type: String, enum: ['editor', 'viewer'], default: 'editor' },
    /** The code stops working after this. A missing value means it does not work. */
    inviteExpiresAt: { type: Date },
    expiresAt: { type: Date },
  },
  { timestamps: true }
);

boardSchema.index({ ownerId: 1 });
boardSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Board = model('Board', boardSchema);
