import type { AiGateway } from './ai/usage';
import type { Env } from './config/env';
import type { IndexQueue } from './queue/indexQueue';
import type { RetrieverStore } from './rag/store';
import type { Realtime } from './realtime/events';
import type { CacheStore } from './services/cache';
import type { GitHubApi } from './services/github';
import type { GitHubFor } from './services/githubAccess';
import type { GitHubOAuth } from './services/githubOAuth';
import type { Mailer } from './services/mailer';
import type { Tokens } from './services/tokens';

/**
 * Everything the routes need, passed in rather than imported. Production wires real
 * services; tests pass in-memory fakes for GitHub, the model and Redis.
 */
export interface Deps {
  env: Env;
  cache: CacheStore;
  tokens: Tokens;
  /** Reads public repositories. */
  github: GitHubApi;
  /** A client for one user: their own token if they connected GitHub. */
  githubFor?: GitHubFor;
  /** Present only when GitHub sign-in is configured. */
  oauth?: GitHubOAuth;
  /** Present only when account email can be delivered. */
  mailer?: Mailer;
  ai: AiGateway;
  realtime: Realtime;
  queue: IndexQueue;
  retrievers: RetrieverStore;
}
