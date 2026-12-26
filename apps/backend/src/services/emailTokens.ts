import { createHash, randomBytes } from 'node:crypto';
import { EmailPurpose, EmailToken } from '../models/EmailToken';

const MINUTE = 60 * 1000;

export const LIFETIME_MS: Record<EmailPurpose, number> = {
  reset: 30 * MINUTE,
  verify: 24 * 60 * MINUTE,
};

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** A new link replaces any earlier one of the same kind. */
export const issueEmailToken = async (userId: string, purpose: EmailPurpose) => {
  const token = randomBytes(32).toString('base64url');
  await EmailToken.deleteMany({ userId, purpose });
  await EmailToken.create({
    userId,
    purpose,
    tokenHash: hash(token),
    expiresAt: new Date(Date.now() + LIFETIME_MS[purpose]),
  });
  return token;
};

/** Use a link up. Deleting as we read means that only one request can ever succeed. */
export const consumeEmailToken = async (token: string, purpose: EmailPurpose) => {
  const found = await EmailToken.findOneAndDelete({
    tokenHash: hash(token),
    purpose,
    expiresAt: { $gt: new Date() },
  });
  return found ? String(found.userId) : null;
};
