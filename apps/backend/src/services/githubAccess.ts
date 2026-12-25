import logger from '../config/logger';
import { User } from '../models/User';
import type { Vault } from './crypto';
import { GitHubApi, GitHubClient } from './github';
import type { GitHubOAuth, OAuthTokens } from './githubOAuth';

export interface GitHubAccess {
  client: GitHubApi;
  /** Keeps cached responses from one person's token away from everyone else. */
  scope: string;
}

export type GitHubFor = (userId: string) => Promise<GitHubAccess>;

export const saveTokens = (userId: string, vault: Vault, tokens: OAuthTokens) =>
  User.updateOne(
    { _id: userId },
    {
      'github.accessToken': vault.seal(tokens.accessToken),
      'github.refreshToken': tokens.refreshToken ? vault.seal(tokens.refreshToken) : null,
      'github.expiresAt': tokens.expiresAt ?? null,
    }
  );

/**
 * Use the person's own GitHub token when they have connected one, which also reaches
 * their private repositories. Otherwise use the public client.
 */
export const createGitHubAccess = (
  publicClient: GitHubApi,
  oauth: GitHubOAuth | null,
  vault: Vault | null
): GitHubFor => {
  const anonymous = { client: publicClient, scope: 'public' };

  return async (userId) => {
    if (!oauth || !vault) return anonymous;
    const user = await User.findById(userId).select('+github.accessToken +github.refreshToken');
    const github = user?.github;
    if (!github?.accessToken) return anonymous;

    try {
      let accessToken = vault.open(github.accessToken);
      const expiring = github.expiresAt && github.expiresAt.getTime() < Date.now() + 60_000;
      if (expiring && github.refreshToken) {
        const next = await oauth.refresh(vault.open(github.refreshToken));
        await saveTokens(userId, vault, next);
        accessToken = next.accessToken;
      }
      return { client: new GitHubClient(accessToken, { allowPrivate: true }), scope: userId };
    } catch (error) {
      logger.warn('Stored GitHub token could not be used', { userId, error: (error as Error).message });
      return anonymous;
    }
  };
};
