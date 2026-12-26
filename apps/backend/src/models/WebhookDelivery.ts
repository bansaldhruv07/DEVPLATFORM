import { Schema, model } from 'mongoose';

/** GitHub's id for each delivery already handled, so that a redelivery does nothing twice. */
const webhookDeliverySchema = new Schema(
  { _id: { type: String, required: true }, event: { type: String, required: true } },
  { timestamps: true, versionKey: false }
);

webhookDeliverySchema.index({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

export const WebhookDelivery = model('WebhookDelivery', webhookDeliverySchema);
