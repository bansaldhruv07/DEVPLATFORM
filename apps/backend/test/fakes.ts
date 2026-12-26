import { createHash } from 'node:crypto';
import type { z } from 'zod';
import type { AiProvider, EmbedKind, GenerateRequest, StreamEvent } from '../src/ai/provider';
import { tokenize } from '../src/rag/tokenize';
import { normalize } from '../src/rag/vector';
import { notFound } from '../src/lib/errors';
import type { GitHubApi, RepoInfo } from '../src/services/github';

/** A deterministic stand-in for the model: no network, no cost. */
export class FakeAi implements AiProvider {
  readonly prompts: string[] = [];
  nextJson: unknown = {};

  async *stream(request: GenerateRequest): AsyncGenerator<StreamEvent> {
    this.prompts.push(request.prompt);
    yield { type: 'delta', text: 'Sessions are renewed ' };
    yield { type: 'delta', text: 'in auth.ts [1].' };
    yield { type: 'done', model: 'fake', usage: { inputTokens: 10, outputTokens: 5 } };
  }

  async generateJson<T extends z.ZodType>(request: GenerateRequest & { schema: T }) {
    this.prompts.push(request.prompt);
    return {
      data: request.schema.parse(this.nextJson) as z.infer<T>,
      model: 'fake',
      usage: { inputTokens: 10, outputTokens: 5 },
    };
  }

  /** Hashed bag of words, so texts that share words get similar vectors. */
  async embed(texts: string[], _kind: EmbedKind) {
    return texts.map((text) => {
      const vector = new Array<number>(32).fill(0);
      for (const token of tokenize(text)) {
        let hash = 0;
        for (const char of token) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
        vector[hash % 32] += 1;
      }
      return normalize(vector);
    });
  }
}

export const FILES: Record<string, string> = {
  'README.md': '# Sample\nA small sample service.',
  'src/auth.ts': 'export function refreshSession(token: string) {\n  return verify(token);\n}',
  'src/chart.ts': 'export function drawChart(points: number[]) {\n  return points.length;\n}',
  'node_modules/dep/index.js': 'module.exports = {};',
};

export const fakeGitHub: GitHubApi = {
  async getRepo(owner, repo) {
    if (repo === 'missing') throw notFound('Not found on GitHub. Is it public?');
    return {
      name: repo, full_name: `${owner}/${repo}`, private: false, description: 'Sample',
      html_url: `https://github.com/${owner}/${repo}`, stargazers_count: 10, forks_count: 2,
      open_issues_count: 1, subscribers_count: 1, created_at: '2025-01-01T00:00:00Z',
      pushed_at: new Date().toISOString(), language: 'TypeScript', license: null,
      default_branch: 'main',
    } satisfies RepoInfo;
  },
  getCommitSha: async () => 'abc123',
  getTree: async () =>
    Object.entries(FILES).map(([path, content]) => ({
      path,
      type: 'blob' as const,
      size: content.length,
      sha: createHash('sha1').update(content).digest('hex'),
    })),
  getFile: async (_o, _r, _s, path) => {
    if (!(path in FILES)) throw notFound('Not found on GitHub. Is it public?');
    return FILES[path];
  },
  getLanguages: async () => ({ TypeScript: 100 }),
  getCommitActivity: async () => [{ week: 0, total: 4 }],
  getReadme: async () => FILES['README.md'],
  getContributorCount: async () => 2,
  getIssue: async (_o, _r, number) => ({
    title: 'Sessions are not refreshed',
    body: 'refreshSession rejects a valid token',
    html_url: `https://github.com/acme/sample/issues/${number}`,
    state: 'open',
  }),
  getBranches: async () => [
    { name: 'main', commit: { sha: 'abc123' } },
    { name: 'dev', commit: { sha: 'def456' } },
  ],
  getCommits: async () => [
    {
      sha: 'abc123',
      html_url: 'https://github.com/a/b/commit/abc123',
      commit: { message: 'First commit', author: { name: 'Ada', date: '2026-01-02T00:00:00Z' } },
      author: { login: 'ada' },
    },
  ],
  getPull: async (_o, _r, number) => ({ title: 'Sample', html_url: 'https://github.com/a/b/pull/1', number, changed_files: 1 }),
  getCommit: async (_o, _r, sha) => ({
    sha,
    html_url: `https://github.com/a/b/commit/${sha}`,
    commit: { message: 'First commit\n\nDetails', author: { name: 'Ada', date: '2026-01-02T00:00:00Z' } },
    author: { login: 'ada' },
    stats: { additions: 2, deletions: 1 },
    files: [{ filename: 'src/a.ts', status: 'modified', additions: 2, deletions: 1, patch: '@@ -1 +1,2 @@\n-a\n+b\n+c' }],
  }),
  listPulls: async (_o, _r, state) => [
    { title: 'Add sessions', html_url: 'https://github.com/a/b/pull/7', number: 7, changed_files: 1, state: state === 'closed' ? 'closed' : 'open', user: { login: 'ada' }, created_at: '2026-01-03T00:00:00Z', head: { ref: 'sessions' }, base: { ref: 'main' } },
  ],
  listUserRepos: async (page) =>
    page > 1
      ? []
      : ['mine/api', 'mine/web', 'team/secret'].map((name) => ({
          name: name.split('/')[1], full_name: name, private: name === 'team/secret', description: `The ${name.split('/')[1]}`,
          html_url: `https://github.com/${name}`, stargazers_count: 0, forks_count: 0, open_issues_count: 0,
          subscribers_count: 0, created_at: '2025-01-01T00:00:00Z', pushed_at: '2026-01-01T00:00:00Z',
          language: 'TypeScript', license: null, default_branch: 'main',
        })),
  getPullFiles: async () => [{ filename: 'src/a.ts', status: 'modified', patch: '@@ -1 +1,2 @@\n const a = 1;\n+eval(input);' }],
};
