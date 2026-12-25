import type { z } from 'zod';

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

export interface ChatTurn {
  role: 'user' | 'model';
  text: string;
}

export interface GenerateRequest {
  system: string;
  prompt: string;
  history?: ChatTurn[];
  temperature?: number;
  signal?: AbortSignal;
}

export type StreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; model: string; usage: Usage };

export type EmbedKind = 'document' | 'query';

/**
 * Everything the app needs from a language model. Features depend on this interface,
 * not on a vendor SDK, so tests can use a fake and the vendor can be swapped.
 */
export interface AiProvider {
  stream(request: GenerateRequest): AsyncGenerator<StreamEvent>;
  generateJson<T extends z.ZodType>(
    request: GenerateRequest & { schema: T }
  ): Promise<{ data: z.infer<T>; model: string; usage: Usage }>;
  /** Returns one unit-length vector per input, in the same order. */
  embed(texts: string[], kind: EmbedKind, signal?: AbortSignal): Promise<number[][]>;
}
