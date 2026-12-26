import { Schema, model, Types } from 'mongoose';

const RETENTION_SECONDS = 30 * 24 * 60 * 60;

const notificationSchema = new Schema(
  {
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    tone: { type: String, enum: ['good', 'bad', 'info'], default: 'info' },
    title: { type: String, required: true, maxlength: 200 },
    body: { type: String, default: '', maxlength: 500 },
    /** A path inside the app. */
    link: { type: String },
    readAt: { type: Date, default: null },
  },
  { timestamps: true }
);

notificationSchema.index({ userId: 1, createdAt: -1, _id: -1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: RETENTION_SECONDS });

export const Notification = model('Notification', notificationSchema);
