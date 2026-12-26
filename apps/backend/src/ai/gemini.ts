import { GoogleGenAI, GenerateContentResponse } from '@google/genai';
import { z } from 'zod';
import logger from '../config/logger';
import { AppError, QuotaError } from '../lib/errors';
import { normalize } from '../rag/vector';
import type { AiProvider, EmbedKind, GenerateRequest, StreamEvent, Usage } from './provider';

const REQUEST_TIMEOUT_MS = 60_000;
const EMBEDDING_DIMENSIONS = 768;
const EMBED_BATCH_SIZE = 50;
// 429 is left out: quota is handled by the caller, which knows how long to wait.
const RETRYABLE_STATUSES = [408, 500, 502, 503, 504];

interface Options {
  apiKey: string;
  models: string[];
  embedModel: string;
  maxOutputTokens: number;
}

const statusOf = (error: unknown): number | undefined =>
  (error as { status?: number } | undefined)?.status;

/**
 * Is it worth asking a different model? Overload, missing models, quota and network
 * failures are specific to one model. A bad request or bad key would fail everywhere.
 */
export const shouldFallBack = (error: unknown): boolean => {
  const status = statusOf(error);
  return status === undefined || status === 404 || status === 429 || status >= 500;
};

/** Read how long to wait, and whether it is a daily limit, from a 429 response. */
export const quotaError = (message: string): QuotaError => {
  const seconds = /"retryDelay"\s*:\s*"([\d.]+)s"|retry in ([\d.]+)s/i.exec(message);
  const delay = Number(seconds?.[1] ?? seconds?.[2]);
  return new QuotaError(delay ? Math.ceil(delay * 1000) : undefined, /PerDay/i.test(message));
};

const toAppError = (error: unknown): Error => {
  if (error instanceof AppError) return error;
  if (statusOf(error) === 429) return quotaError(String((error as Error).message));
  return new AppError(502, 'The AI service is unavailable. Please try again.', 'ai_unavailable');
};

const usageOf = (response?: GenerateContentResponse): Usage => {
  const meta = response?.usageMetadata;
  return {
    inputTokens: meta?.promptTokenCount ?? 0,
    // Reasoning tokens are billed as output, so they are counted with it.
    outputTokens: (meta?.candidatesTokenCount ?? 0) + (meta?.thoughtsTokenCount ?? 0),
  };
};

export class GeminiProvider implements AiProvider {
  private readonly client: GoogleGenAI;

  constructor(private readonly options: Options) {
    this.client = new GoogleGenAI({
      apiKey: options.apiKey,
      // The SDK retries five times by default, which can hang a request for minutes.
      httpOptions: { retryOptions: { attempts: 2, httpStatusCodes: RETRYABLE_STATUSES } },
    });
  }

  private params(model: string, request: GenerateRequest, extra: object = {}) {
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);

    return {
      model,
      contents: [
        ...(request.history ?? []).map((turn) => ({ role: turn.role, parts: [{ text: turn.text }] })),
        { role: 'user', parts: [{ text: request.prompt }] },
      ],
      config: {
        systemInstruction: request.system,
        temperature: request.temperature ?? 0.2,
        maxOutputTokens: this.options.maxOutputTokens,
        abortSignal: request.signal ? AbortSignal.any([request.signal, timeout]) : timeout,
        ...extra,
      },
    };
  }

  /** Try each configured model in turn until one succeeds. */
  private async withFallback<T>(
    run: (model: string) => Promise<T>,
    signal?: AbortSignal
  ): Promise<T> {
    let lastError: unknown;

    for (const model of this.options.models) {
      try {
        return await run(model);
      } catch (error) {
        lastError = error;
        logger.warn('Model call failed', { model, status: statusOf(error) });
        if (signal?.aborted || !shouldFallBack(error)) break;
      }
    }

    throw toAppError(lastError);
  }

  async *stream(request: GenerateRequest): AsyncGenerator<StreamEvent> {
    // Fallback is only possible before the first token; after that the user has seen text.
    const opened = await this.withFallback(async (model) => {
      const iterator = (
        await this.client.models.generateContentStream(this.params(model, request))
      )[Symbol.asyncIterator]();
      return { model, iterator, first: await iterator.next() };
    }, request.signal);

    let step = opened.first;
    let last: GenerateContentResponse | undefined;

    try {
      while (!step.done) {
        last = step.value;
        if (last.text) yield { type: 'delta', text: last.text };
        step = await opened.iterator.next();
      }
    } catch (error) {
      throw toAppError(error);
    }

    yield { type: 'done', model: opened.model, usage: usageOf(last) };
  }

  async generateJson<T extends z.ZodType>(request: GenerateRequest & { schema: T }) {
    // `$schema` is metadata the API does not accept.
    const { $schema, ...jsonSchema } = z.toJSONSchema(request.schema) as Record<string, unknown>;

    return this.withFallback(async (model) => {
      const response = await this.client.models.generateContent(
        this.params(model, request, {
          responseMimeType: 'application/json',
          responseJsonSchema: jsonSchema,
        })
      );

      // The API is asked to follow the schema, but model output is still untrusted input.
      const parsed = request.schema.safeParse(JSON.parse(response.text ?? ''));
      if (!parsed.success) throw new Error('Model returned data in the wrong shape');

      return { data: parsed.data as z.infer<T>, model, usage: usageOf(response) };
    }, request.signal);
  }

  async embed(texts: string[], kind: EmbedKind, signal?: AbortSignal): Promise<number[][]> {
    const vectors: number[][] = [];

    for (let start = 0; start < texts.length; start += EMBED_BATCH_SIZE) {
      const batch = texts.slice(start, start + EMBED_BATCH_SIZE);
      try {
        const response = await this.client.models.embedContent({
          model: this.options.embedModel,
          contents: batch,
          config: {
            taskType: kind === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT',
            outputDimensionality: EMBEDDING_DIMENSIONS,
            abortSignal: signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          },
        });

        if (response.embeddings?.length !== batch.length) {
          throw new Error('Embedding response did not match the request');
        }
        // Shortened embeddings are not unit length, so normalise before comparing them.
        vectors.push(...response.embeddings.map((item) => normalize(item.values ?? [])));
      } catch (error) {
        logger.warn('Embedding call failed', { status: statusOf(error) });
        throw toAppError(error);
      }
    }

    return vectors;
  }
}

/** Used when no API key is configured: the rest of the app keeps working. */
export class UnconfiguredProvider implements AiProvider {
  private fail(): never {
    throw new AppError(503, 'AI features need GEMINI_API_KEY to be set on the server.', 'ai_off');
  }

  async *stream(): AsyncGenerator<StreamEvent> {
    this.fail();
  }

  async generateJson(): Promise<never> {
    this.fail();
  }

  async embed(): Promise<never> {
    this.fail();
  }
}
