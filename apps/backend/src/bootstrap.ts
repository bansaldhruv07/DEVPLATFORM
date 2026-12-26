/** Services that the API process and the worker process both need. */
import { GeminiProvider, UnconfiguredProvider } from './ai/gemini';
import { AiGateway } from './ai/usage';
import { Env, githubSignInEnabled } from './config/env';
import type { CacheStore } from './services/cache';
import { createVault } from './services/crypto';
import { GitHubClient } from './services/github';
import { createGitHubAccess } from './services/githubAccess';
import { createGitHubOAuth } from './services/githubOAuth';

export const createServices = (env: Env, cache: CacheStore) => {
  const provider = env.GEMINI_API_KEY
    ? new GeminiProvider({
        apiKey: env.GEMINI_API_KEY,
        models: env.GEMINI_MODELS.split(',').map((m) => m.trim()).filter(Boolean),
        embedModel: env.GEMINI_EMBED_MODEL,
        maxOutputTokens: env.AI_MAX_OUTPUT_TOKENS,
      })
    : new UnconfiguredProvider();

  const github = new GitHubClient(env.GITHUB_TOKEN);
  const oauth = githubSignInEnabled(env)
    ? createGitHubOAuth(env.GITHUB_CLIENT_ID!, env.GITHUB_CLIENT_SECRET!)
    : undefined;
  const githubFor = createGitHubAccess(
    github,
    oauth ?? null,
    env.TOKEN_ENCRYPTION_KEY ? createVault(env.TOKEN_ENCRYPTION_KEY) : null
  );

  return { ai: new AiGateway(provider, cache, env), github, githubFor, oauth };
};
