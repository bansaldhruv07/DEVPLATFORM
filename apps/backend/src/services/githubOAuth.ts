import { AppError } from '../lib/errors';

export interface OAuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: Date;
}

export interface GitHubProfile {
  id: number;
  login: string;
  name: string | null;
  /** Only ever a primary address that GitHub has verified. */
  email: string | null;
}

/** GitHub's web sign-in flow. An interface so that tests need no real GitHub. */
export interface GitHubOAuth {
  authorizeUrl(state: string, redirectUri: string): string;
  exchange(code: string, redirectUri: string): Promise<OAuthTokens>;
  refresh(refreshToken: string): Promise<OAuthTokens>;
  profile(accessToken: string): Promise<GitHubProfile>;
}

const failed = () => new AppError(502, 'GitHub sign-in failed. Please try again.', 'github_oauth');

export const createGitHubOAuth = (clientId: string, clientSecret: string): GitHubOAuth => {
  const token = async (params: Record<string, string>): Promise<OAuthTokens> => {
    const response = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, ...params }),
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);

    const body = (await response?.json().catch(() => null)) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    } | null;
    if (!body?.access_token) throw failed();

    return {
      accessToken: body.access_token,
      refreshToken: body.refresh_token,
      expiresAt: body.expires_in ? new Date(Date.now() + body.expires_in * 1000) : undefined,
    };
  };

  const api = async <T>(path: string, accessToken: string): Promise<T> => {
    const response = await fetch(`https://api.github.com${path}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${accessToken}`,
        'User-Agent': 'DevPlatform',
      },
      signal: AbortSignal.timeout(15_000),
    }).catch(() => null);
    if (!response?.ok) throw failed();
    return response.json() as Promise<T>;
  };

  return {
    // A GitHub App ignores the scope and grants the permissions it was registered with
    // (read-only is enough). A classic OAuth App honours it.
    authorizeUrl: (state, redirectUri) =>
      `https://github.com/login/oauth/authorize?${new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: 'read:user user:email',
        state,
      })}`,
    exchange: (code, redirectUri) => token({ code, redirect_uri: redirectUri }),
    refresh: (refreshToken) => token({ grant_type: 'refresh_token', refresh_token: refreshToken }),

    async profile(accessToken) {
      const user = await api<{ id: number; login: string; name: string | null }>('/user', accessToken);
      const emails = await api<Array<{ email: string; primary: boolean; verified: boolean }>>(
        '/user/emails',
        accessToken
      ).catch(() => []);
      const email = emails.find((e) => e.primary && e.verified)?.email ?? null;
      return { id: user.id, login: user.login, name: user.name, email };
    },
  };
};
