/**
 * GitHub's push and visibility events. Anyone on the internet can reach this URL, so
 * nothing is read until the signature shows the body came from someone holding the
 * shared secret.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';
import express, { Router } from 'express';
import { z } from 'zod';
import logger from '../config/logger';
import type { Deps } from '../deps';
import { AppError, badRequest, notFound } from '../lib/errors';
import { rateLimit } from '../middleware/rateLimit';
import { Board } from '../models/Board';
import { RepoIndex } from '../models/RepoIndex';
import { Repository } from '../models/Repository';
import { WebhookDelivery } from '../models/WebhookDelivery';
import { notify } from '../services/notifications';

export const signatureMatches = (secret: string, body: Buffer, header: string | undefined) => {
  if (!header) return false;
  const expected = Buffer.from(`sha256=${createHmac('sha256', secret).update(body).digest('hex')}`);
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
};

const repository = z.object({
  name: z.string(),
  owner: z.object({ login: z.string() }),
  private: z.boolean(),
  default_branch: z.string(),
});
const push = z.object({ ref: z.string(), after: z.string().regex(/^[a-f0-9]{40}$/), repository });
const visibility = z.object({ action: z.string(), repository });

export const webhookRoutes = (deps: Deps) => {
  const { env, cache, github, githubFor, realtime } = deps;
  const router = Router();

  /** A push tells us something about a private repository only those who can read it may learn. */
  const canStillRead = async (userId: string, owner: string, repo: string) => {
    if (!githubFor) return false;
    try {
      await (await githubFor(userId)).client.getRepo(owner, repo);
      return true;
    } catch {
      return false;
    }
  };

  const onPush = async (event: z.infer<typeof push>) => {
    const { name: repo, owner: { login: owner }, default_branch: branch } = event.repository;
    // Deleting a branch arrives as a push of all zeros.
    if (event.ref !== `refs/heads/${branch}` || /^0+$/.test(event.after)) return 0;

    const connected = await Repository.find({ owner, repo, headSha: { $ne: event.after } });
    let updated = 0;
    for (const record of connected) {
      const userId = String(record.userId);
      const isPrivate = event.repository.private || record.isPrivate;
      if (isPrivate && !(await canStillRead(userId, owner, repo))) continue;

      record.set({ headSha: event.after, pushedAt: new Date(), syncedAt: new Date() });
      await record.save();
      updated++;
      await notify(
        userId,
        {
          category: 'repositories',
          title: `New commits in ${owner}/${repo}`,
          body: `${branch} moved to ${event.after.slice(0, 7)}.`,
          link: `/dashboard/repositories/${record.id}`,
        },
        realtime
      );
    }
    return updated;
  };

  const onVisibility = async (event: z.infer<typeof visibility>) => {
    if (event.action !== 'privatized' && event.action !== 'publicized') return 0;
    const { name: repo, owner: { login: owner } } = event.repository;
    const isPrivate = event.action === 'privatized';
    const [result] = await Promise.all([
      Repository.updateMany({ owner, repo }, { isPrivate }),
      RepoIndex.updateMany({ owner, repo }, { isPrivate }),
      // Project members must not see the name of a repository that is now private.
      isPrivate ? Board.updateMany({}, { $pull: { repositories: { owner, repo } } }) : null,
    ]);
    return result.modifiedCount;
  };

  router.post(
    '/github',
    rateLimit(cache, { name: 'webhook', limit: 300, windowSeconds: 60 }),
    express.raw({ type: '*/*', limit: '5mb' }),
    async (req, res) => {
      const secret = env.GITHUB_WEBHOOK_SECRET;
      if (!secret) throw notFound('Route not found');

      const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!signatureMatches(secret, body, req.get('x-hub-signature-256'))) {
        throw new AppError(401, 'The signature does not match', 'bad_signature');
      }
      const delivery = req.get('x-github-delivery');
      const name = req.get('x-github-event');
      if (!delivery || delivery.length > 100 || !name) throw badRequest('Not a GitHub delivery');

      let payload: unknown;
      try {
        payload = JSON.parse(body.toString('utf8'));
      } catch {
        throw badRequest('Send the webhook as application/json');
      }

      try {
        await WebhookDelivery.create({ _id: delivery, event: name.slice(0, 50) });
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error;
        return res.json({ success: true, data: { duplicate: true } });
      }

      try {
        let updated = 0;
        if (name === 'push') {
          const event = push.safeParse(payload);
          if (event.success) updated = await onPush(event.data);
        } else if (name === 'repository') {
          const event = visibility.safeParse(payload);
          if (event.success) updated = await onVisibility(event.data);
        }
        res.json({ success: true, data: { updated } });
      } catch (error) {
        // Forget the delivery, so that GitHub's "redeliver" runs it again.
        await WebhookDelivery.deleteOne({ _id: delivery });
        logger.error('Webhook failed', { delivery, event: name, error: (error as Error).message });
        throw error;
      }
    }
  );

  return router;
};
