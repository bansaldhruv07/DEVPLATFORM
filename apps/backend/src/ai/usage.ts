import type { Env } from '../config/env';
import logger from '../config/logger';
import { AppError } from '../lib/errors';
import { AiFeature, AiUsage } from '../models/AiUsage';
import type { CacheStore } from '../services/cache';
import type { AccessPayload } from '../services/tokens';
import type { AiProvider, GenerateRequest, Usage } from './provider';

const DAY_SECONDS = 24 * 60 * 60;

/** Wraps the model provider with per-user daily quotas and usage recording. */
export class AiGateway {
  constructor(
    private readonly provider: AiProvider,
    private readonly cache: CacheStore,
    private readonly env: Env
  ) {}

  /** A quota counter, refusing in production when it cannot be read: model calls cost money. */
  private async count(key: string): Promise<number> {
    const used = await this.cache.increment(key, DAY_SECONDS);
    if (used === null && this.env.NODE_ENV === 'production') {
      throw new AppError(503, 'AI features are temporarily unavailable.', 'quota_down');
    }
    return used ?? 0;
  }

  /** Count one AI action against the user's daily allowance. Call before doing any work. */
  async consumeQuota(user: AccessPayload): Promise<void> {
    const day = new Date().toISOString().slice(0, 10);
    const limit = user.isDemo ? this.env.AI_DEMO_DAILY_LIMIT : this.env.AI_DAILY_LIMIT;
    const used = await this.count(`quota:${user.userId}:${day}`);

    if (used > limit) {
      throw new AppError(429, `Daily AI limit of ${limit} reached. It resets at 00:00 UTC.`, 'quota');
    }

    if (user.isDemo) {
      const shared = await this.count(`quota:demo:${day}`);
      if (shared > this.env.AI_DEMO_GLOBAL_LIMIT) {
        throw new AppError(429, 'The demo has hit its daily AI limit. Create an account to continue.', 'quota');
      }
    }
  }

  private async record(
    userId: string,
    feature: AiFeature,
    startedAt: number,
    result: { model?: string; usage?: Usage; ok: boolean }
  ) {
    try {
      await AiUsage.create({
        userId,
        feature,
        model: result.model,
        ...result.usage,
        latencyMs: Date.now() - startedAt,
        ok: result.ok,
      });
    } catch (error) {
      logger.warn('Could not record AI usage', { error: (error as Error).message });
    }
  }

  /** Stream text to `onDelta` and return the full answer. */
  async stream(
    userId: string,
    feature: AiFeature,
    request: GenerateRequest,
    onDelta: (text: string) => void
  ) {
    const startedAt = Date.now();
    let text = '';

    try {
      for await (const event of this.provider.stream(request)) {
        if (event.type === 'delta') {
          text += event.text;
          onDelta(event.text);
        } else {
          await this.record(userId, feature, startedAt, { ...event, ok: true });
          return { text, model: event.model, usage: event.usage, latencyMs: Date.now() - startedAt };
        }
      }
      throw new AppError(502, 'The AI response ended unexpectedly.', 'ai_unavailable');
    } catch (error) {
      // A reader closing the tab is not a model failure.
      if (!request.signal?.aborted) await this.record(userId, feature, startedAt, { ok: false });
      throw error;
    }
  }

  async generateJson<T extends Parameters<AiProvider['generateJson']>[0]['schema']>(
    userId: string,
    feature: AiFeature,
    request: GenerateRequest & { schema: T }
  ) {
    const startedAt = Date.now();
    try {
      const result = await this.provider.generateJson(request);
      await this.record(userId, feature, startedAt, { ...result, ok: true });
      return result;
    } catch (error) {
      await this.record(userId, feature, startedAt, { ok: false });
      throw error;
    }
  }

  embed(...args: Parameters<AiProvider['embed']>) {
    return this.provider.embed(...args);
  }
}
