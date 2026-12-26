import logger from '../config/logger';
import { AppError, badRequest, notFound } from '../lib/errors';

export interface RepoInfo {
  name: string;
  full_name: string;
  private: boolean;
  description: string | null;
  html_url: string;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  subscribers_count: number;
  created_at: string;
  pushed_at: string;
  language: string | null;
  license: { name: string } | null;
  default_branch: string;
}

export interface TreeEntry {
  path: string;
  type: 'blob' | 'tree' | 'commit';
  size?: number;
  sha?: string;
}

export interface CommitWeek {
  week: number;
  total: number;
}

export interface PullRequest {
  title: string;
  html_url: string;
  number: number;
  changed_files: number;
  state?: string;
  draft?: boolean;
  body?: string | null;
  user?: { login: string } | null;
  created_at?: string;
  updated_at?: string;
  merged_at?: string | null;
  additions?: number;
  deletions?: number;
  commits?: number;
  head?: { ref: string };
  base?: { ref: string };
}

export interface PullFile {
  filename: string;
  status: string;
  patch?: string;
  additions?: number;
  deletions?: number;
}

export interface Issue {
  title: string;
  body: string | null;
  html_url: string;
  state: string;
}

export interface Branch {
  name: string;
  commit: { sha: string };
}

export interface CommitDetail extends Commit {
  stats?: { additions: number; deletions: number };
  files?: PullFile[];
}

export type PullState = 'open' | 'closed' | 'all';

export interface Commit {
  sha: string;
  html_url: string;
  commit: { message: string; author: { name: string; date: string } | null };
  author: { login: string } | null;
}

export interface GitHubApi {
  getRepo(owner: string, repo: string): Promise<RepoInfo>;
  getCommitSha(owner: string, repo: string, ref: string): Promise<string>;
  getTree(owner: string, repo: string, sha: string): Promise<TreeEntry[]>;
  getFile(owner: string, repo: string, sha: string, path: string): Promise<string>;
  getLanguages(owner: string, repo: string): Promise<Record<string, number>>;
  getCommitActivity(owner: string, repo: string): Promise<CommitWeek[]>;
  getReadme(owner: string, repo: string): Promise<string | null>;
  getContributorCount(owner: string, repo: string): Promise<number>;
  getPull(owner: string, repo: string, number: number): Promise<PullRequest>;
  getPullFiles(owner: string, repo: string, number: number): Promise<PullFile[]>;
  getBranches(owner: string, repo: string): Promise<Branch[]>;
  getIssue(owner: string, repo: string, number: number): Promise<Issue>;
  getCommits(owner: string, repo: string, sha: string, page?: number): Promise<Commit[]>;
  getCommit(owner: string, repo: string, sha: string): Promise<CommitDetail>;
  listPulls(owner: string, repo: string, state: PullState, page: number): Promise<PullRequest[]>;
  /** The repositories the token's owner can reach, most recently pushed first. */
  listUserRepos(page: number): Promise<RepoInfo[]>;
}

// Strict patterns: only validated names are ever placed into a request URL.
const OWNER = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})';
const REPO = '[A-Za-z0-9._-]{1,100}';
const REPO_URL = new RegExp(
  `^(?:https?://)?(?:www\\.)?github\\.com/(${OWNER})/(${REPO}?)(?:\\.git)?(?:[/?#].*)?$`
);
const PULL_URL = new RegExp(
  `^(?:https?://)?(?:www\\.)?github\\.com/(${OWNER})/(${REPO})/pull/(\\d{1,8})(?:[/?#].*)?$`
);

export const parseRepoUrl = (input: string) => {
  const text = input.trim();
  const match = REPO_URL.exec(text) ?? new RegExp(`^(${OWNER})/(${REPO})$`).exec(text);
  if (!match || /^\.+$/.test(match[2])) {
    throw badRequest('Enter a GitHub repository, like https://github.com/owner/name');
  }
  return { owner: match[1], repo: match[2].replace(/\.git$/, '') };
};

/**
 * A branch name, tag or commit id that is safe to place in a URL. Dot segments would
 * be resolved by the URL parser and could point at a different repository.
 */
export const isSafeRef = (ref: string) =>
  /^[A-Za-z0-9._/#@+-]{1,200}$/.test(ref) && isSafePath(ref);

/** A repository-relative file path with no way to climb out of the repository. */
export const isSafePath = (path: string) =>
  path.length > 0 &&
  path.length <= 500 &&
  !path.includes('\\') &&
  path.split('/').every((part) => part !== '' && part !== '.' && part !== '..');

export const parseIssueUrl = (input: string) => {
  const match = ISSUE_URL.exec(input.trim());
  if (!match || /^\.+$/.test(match[2])) {
    throw badRequest('Enter an issue link, like https://github.com/owner/name/issues/42');
  }
  return { owner: match[1], repo: match[2], number: Number(match[3]) };
};

export const parsePullUrl = (input: string) => {
  const match = PULL_URL.exec(input.trim());
  if (!match || /^\.+$/.test(match[2])) {
    throw badRequest('Enter a pull request link, like https://github.com/owner/name/pull/42');
  }
  return { owner: match[1], repo: match[2], number: Number(match[3]) };
};

const ISSUE_URL = new RegExp(
  `^(?:https?://)?(?:www\\.)?github\\.com/(${OWNER})/(${REPO})/issues/(\\d{1,8})(?:[/?#].*)?$`
);

/** Commits and pull requests per page. */
export const PAGE_SIZE = 30;

const API = 'https://api.github.com';
const RAW = 'https://raw.githubusercontent.com';
const TIMEOUT_MS = 15_000;

export class GitHubClient implements GitHubApi {
  /**
   * `allowPrivate` must only be true for a token belonging to the person asking. The
   * server's own token may see its owner's private code.
   */
  constructor(
    private token?: string,
    private readonly options: { allowPrivate?: boolean } = {}
  ) {}

  private async request(url: string, accept = 'application/vnd.github+json'): Promise<Response> {
    const headers: Record<string, string> = { Accept: accept, 'User-Agent': 'DevPlatform' };
    const sendToken =
      url.startsWith(API) || (this.options.allowPrivate && url.startsWith(RAW));
    if (this.token && sendToken) headers.Authorization = `Bearer ${this.token}`;

    let response: Response;
    try {
      response = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new AppError(502, 'Could not reach GitHub. Please try again.', 'github_down');
    }

    if (response.status === 401 && headers.Authorization) {
      logger.warn('GITHUB_TOKEN was rejected; continuing without it');
      this.token = undefined;
      return this.request(url, accept);
    }
    // 422 is GitHub's answer for a commit id that does not exist.
    if (response.status === 404 || response.status === 422) throw notFound('Not found on GitHub. Is it public?');
    if (response.status === 403 || response.status === 429) {
      throw new AppError(429, 'GitHub rate limit reached. Try again later.', 'github_limit');
    }
    if (!response.ok) {
      throw new AppError(502, `GitHub returned an error (${response.status}).`, 'github_error');
    }
    return response;
  }

  private async json<T>(path: string): Promise<T> {
    return (await this.request(`${API}${path}`)).json() as Promise<T>;
  }

  async getRepo(owner: string, repo: string) {
    const info = await this.json<RepoInfo>(`/repos/${owner}/${repo}`);
    // The server's token may be able to read its owner's private code. Users must not.
    if (info.private && !this.options.allowPrivate) {
      throw notFound('Not found on GitHub. Is it public?');
    }
    return info;
  }

  async getCommitSha(owner: string, repo: string, ref: string) {
    const commit = await this.json<{ sha: string }>(
      `/repos/${owner}/${repo}/commits/${encodeURIComponent(ref)}`
    );
    return commit.sha;
  }

  async getTree(owner: string, repo: string, sha: string) {
    const body = await this.json<{ tree: TreeEntry[] }>(
      `/repos/${owner}/${repo}/git/trees/${sha}?recursive=1`
    );
    return body.tree;
  }

  async getFile(owner: string, repo: string, sha: string, path: string) {
    const encoded = path.split('/').map(encodeURIComponent).join('/');
    // The raw host serves file contents without using up the API rate limit.
    const response = await this.request(
      `${RAW}/${owner}/${repo}/${sha}/${encoded}`,
      '*/*'
    );
    return response.text();
  }

  getLanguages(owner: string, repo: string) {
    return this.json<Record<string, number>>(`/repos/${owner}/${repo}/languages`);
  }

  async getCommitActivity(owner: string, repo: string): Promise<CommitWeek[]> {
    // GitHub computes these statistics lazily and answers 202 until they are ready.
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await this.request(`${API}/repos/${owner}/${repo}/stats/commit_activity`);
      if (response.status !== 202) {
        const body: unknown = response.status === 204 ? [] : await response.json();
        return Array.isArray(body) ? (body as CommitWeek[]) : [];
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    return [];
  }

  async getReadme(owner: string, repo: string) {
    try {
      const response = await this.request(
        `${API}/repos/${owner}/${repo}/readme`,
        'application/vnd.github.raw+json'
      );
      return await response.text();
    } catch (error) {
      if (error instanceof AppError && error.status === 404) return null;
      throw error;
    }
  }

  async getContributorCount(owner: string, repo: string) {
    // With one item per page, the number of the last page is the total.
    const response = await this.request(
      `${API}/repos/${owner}/${repo}/contributors?per_page=1&anon=true`
    );
    const last = /[?&]page=(\d+)>; rel="last"/.exec(response.headers.get('link') ?? '');
    if (last) return Number(last[1]);
    if (response.status === 204) return 0;
    return ((await response.json()) as unknown[]).length;
  }

  getIssue(owner: string, repo: string, number: number) {
    return this.json<Issue>(`/repos/${owner}/${repo}/issues/${number}`);
  }

  getBranches(owner: string, repo: string) {
    return this.json<Branch[]>(`/repos/${owner}/${repo}/branches?per_page=100`);
  }

  getCommits(owner: string, repo: string, sha: string, page = 1) {
    return this.json<Commit[]>(
      `/repos/${owner}/${repo}/commits?sha=${encodeURIComponent(sha)}&per_page=${PAGE_SIZE}&page=${page}`
    );
  }

  getCommit(owner: string, repo: string, sha: string) {
    return this.json<CommitDetail>(`/repos/${owner}/${repo}/commits/${encodeURIComponent(sha)}`);
  }

  listPulls(owner: string, repo: string, state: PullState, page: number) {
    return this.json<PullRequest[]>(
      `/repos/${owner}/${repo}/pulls?state=${state}&per_page=${PAGE_SIZE}&page=${page}`
    );
  }

  listUserRepos(page: number) {
    return this.json<RepoInfo[]>(`/user/repos?sort=pushed&per_page=100&page=${page}`);
  }

  getPull(owner: string, repo: string, number: number) {
    return this.json<PullRequest>(`/repos/${owner}/${repo}/pulls/${number}`);
  }

  getPullFiles(owner: string, repo: string, number: number) {
    return this.json<PullFile[]>(`/repos/${owner}/${repo}/pulls/${number}/files?per_page=50`);
  }
}
