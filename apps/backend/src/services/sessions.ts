import { createHash, randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import logger from '../config/logger';
import { Session } from '../models/Session';
import type { Tokens } from './tokens';

/** How long a just-replaced refresh token is still accepted. */
export const ROTATION_GRACE_MS = 20_000;
const MAX_SESSIONS_PER_USER = 20;

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

interface Owner {
  userId: string;
  version: number;
}

export const createSessions = (tokens: Tokens, maxAgeMs: number) => {
  const newRefreshToken = (owner: Owner, sessionId: string) =>
    tokens.signRefresh({ ...owner, sid: sessionId, jti: randomUUID() });

  return {
    async start(owner: Owner, userAgent: string) {
      const sessionId = new Types.ObjectId();
      const refreshToken = newRefreshToken(owner, String(sessionId));
      const expiresAt = new Date(Date.now() + maxAgeMs);

      await Session.create({
        _id: sessionId,
        userId: owner.userId,
        tokenHash: hash(refreshToken),
        userAgent: userAgent.slice(0, 300),
        lastUsedAt: new Date(),
        expiresAt,
      });

      // Drop the oldest sessions so that the list cannot grow without limit.
      const stale = await Session.find({ userId: owner.userId })
        .sort({ lastUsedAt: -1 })
        .skip(MAX_SESSIONS_PER_USER)
        .select('_id');
      if (stale.length) await Session.deleteMany({ _id: { $in: stale.map((s) => s._id) } });

      return { sessionId: String(sessionId), refreshToken, expiresAt };
    },

    /**
     * Exchange a refresh token for a new one. Returns null if the session has ended.
     * Presenting a token that was already replaced means it was copied, so the whole
     * session is ended for both the thief and the owner.
     */
    async rotate(owner: Owner, sessionId: string, presented: string) {
      const session = await Session.findOne({ _id: sessionId, userId: owner.userId });
      if (!session || session.expiresAt.getTime() <= Date.now()) return null;

      const presentedHash = hash(presented);
      const current = { sessionId, expiresAt: session.expiresAt };

      if (session.tokenHash === presentedHash) {
        const refreshToken = newRefreshToken(owner, sessionId);
        // The filter includes the old hash, so only one concurrent request can rotate.
        const updated = await Session.updateOne(
          { _id: sessionId, tokenHash: presentedHash },
          {
            tokenHash: hash(refreshToken),
            previousHash: presentedHash,
            rotatedAt: new Date(),
            lastUsedAt: new Date(),
          }
        );
        return { ...current, refreshToken: updated.modifiedCount ? refreshToken : null };
      }

      const recentlyReplaced =
        session.previousHash === presentedHash &&
        session.rotatedAt &&
        Date.now() - session.rotatedAt.getTime() < ROTATION_GRACE_MS;
      // Another tab rotated a moment ago and its new cookie is already in the browser.
      if (recentlyReplaced) return { ...current, refreshToken: null };

      logger.warn('A replaced refresh token was reused; ending the session', { sessionId });
      await session.deleteOne();
      return null;
    },

    end: (sessionId: string, userId: string) => Session.deleteOne({ _id: sessionId, userId }),
    endAll: (userId: string) => Session.deleteMany({ userId }),

    list: (userId: string) =>
      Session.find({ userId, expiresAt: { $gt: new Date() } }).sort({ lastUsedAt: -1 }),
  };
};
