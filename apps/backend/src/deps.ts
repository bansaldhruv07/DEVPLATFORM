import type { AiGateway } from './ai/usage';
import type { Env } from './config/env';
import type { IndexQueue } from './queue/indexQueue';
import type { RetrieverStore } from './rag/store';
import type { Realtime } from './realtime/events';
import type { CacheStore } from './services/cache';
import type { GitHubApi } from './services/github';
import type { Tokens } from './services/tokens';

/**
 * Everything the routes need, passed in rather than imported. Production wires real
 * services; tests pass in-memory fakes for GitHub, the model and Redis.
 */
export interface Deps {
  env: Env;
  cache: CacheStore;
  tokens: Tokens;
  github: GitHubApi;
  ai: AiGateway;
  realtime: Realtime;
  queue: IndexQueue;
  retrievers: RetrieverStore;
}
