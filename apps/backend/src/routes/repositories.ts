import { Router, Request } from 'express';
import { z } from 'zod';
import type { Deps } from '../deps';
import { badRequest, notFound } from '../lib/errors';
import { objectId, parse } from '../lib/validate';
import { authenticate, currentUser } from '../middleware/auth';
import { rateLimit } from '../middleware/rateLimit';
import { RepoIndex } from '../models/RepoIndex';
import { Repository } from '../models/Repository';
import { User } from '../models/User';
import { languageOf } from '../rag/files';
import { isSafePath, isSafeRef, PAGE_SIZE, parseRepoUrl, PullFile, PullRequest } from '../services/github';

const MAX_REPOSITORIES = 50;
const MAX_TREE_ENTRIES = 5000;
const MAX_FILE_BYTES = 200_000;
const MAX_CHANGED_FILES = 50;
const MAX_PATCH_CHARS = 20_000;
/** Pages of 100 read from a connected account: enough to search, without emptying the API limit. */
const ACCOUNT_PAGES = 3;

const refSchema = z.string().refine(isSafeRef, 'Not a valid branch or commit').optional();
/** GitHub numbers its pages; they are passed on as this API's cursor. */
const cursor = z.coerce.number().int().min(1).max(100).default(1);
const querySchema = z.object({ ref: refSchema });
const commitsSchema = querySchema.extend({ cursor });
const pullsSchema = z.object({ state: z.enum(['open', 'closed', 'all']).default('open'), cursor });
const shaSchema = z.string().regex(/^[a-f0-9]{6,40}$/i);
const availableSchema = z.object({ q: z.string().trim().max(100).default(''), cursor });
const fileSchema = querySchema.extend({ path: z.string().refine(isSafePath, 'Not a valid file path') });

export const repositoryRoutes = ({ tokens, cache, github, githubFor }: Deps) => {
  const router = Router();
  router.use(authenticate(tokens));
  router.use(rateLimit(cache, { name: 'repositories', limit: 120, windowSeconds: 60 }));

  const accessFor = async (userId: string) =>
    githubFor ? githubFor(userId) : { client: github, scope: 'public' };

  /** Reuse a recent GitHub answer. Keys include whose access produced it. */
  const cached = async <T>(key: string, seconds: number, load: () => Promise<T>): Promise<T> => {
    const hit = await cache.get<T>(key);
    if (hit !== null) return hit;
    const value = await load();
    await cache.set(key, value, seconds);
    return value;
  };

  const view = (
    repository: InstanceType<typeof Repository>,
    index?: InstanceType<typeof RepoIndex> | null
  ) => ({
    id: repository.id as string,
    owner: repository.owner,
    repo: repository.repo,
    description: repository.description,
    language: repository.language,
    stars: repository.stars,
    isPrivate: repository.isPrivate,
    defaultBranch: repository.defaultBranch,
    headSha: repository.headSha,
    pushedAt: repository.pushedAt,
    syncedAt: repository.syncedAt,
    index: index
      ? {
          id: index.id as string,
          status: index.status,
          // The search index was built from an older commit than the newest one.
          outdated: index.status === 'ready' && index.commitSha !== repository.headSha,
        }
      : null,
  });

  const indexOf = (repository: InstanceType<typeof Repository>) =>
    RepoIndex.findOne({ userId: repository.userId, owner: repository.owner, repo: repository.repo });

  /** Current details of a repository, or "not found" if this user may no longer see it. */
  const snapshot = async (userId: string, owner: string, repo: string) => {
    const { client } = await accessFor(userId);
    const info = await client.getRepo(owner, repo);
    const headSha = await client.getCommitSha(owner, repo, info.default_branch);
    return {
      owner: info.full_name.split('/')[0],
      repo: info.full_name.split('/')[1],
      description: info.description ?? '',
      language: info.language,
      stars: info.stargazers_count,
      isPrivate: info.private,
      defaultBranch: info.default_branch,
      headSha,
      pushedAt: new Date(info.pushed_at),
      syncedAt: new Date(),
    };
  };

  /**
   * The repository and a client allowed to read it. Visibility is checked again
   * (at most a minute old), so that a repository made private stops being served.
   */
  const open = async (req: Request) => {
    const { userId } = currentUser(req);
    const repository = await Repository.findOne({ _id: objectId(req.params.id), userId });
    if (!repository) throw notFound('Repository not found');

    const { client, scope } = await accessFor(userId);
    const { owner, repo } = repository;
    const key = `gh:${scope}:${owner}/${repo}`.toLowerCase();
    const info = await cached(`${key}:info`, 60, () => client.getRepo(owner, repo));

    const resolve = (ref?: string) => {
      const branch = ref ?? info.default_branch;
      return cached(`${key}:ref:${branch}`, 60, () => client.getCommitSha(owner, repo, branch));
    };
    return { repository, client, owner, repo, key, resolve };
  };

  const changedFiles = (files: PullFile[] = []) =>
    files.slice(0, MAX_CHANGED_FILES).map((file) => ({
      path: file.filename,
      status: file.status,
      additions: file.additions ?? 0,
      deletions: file.deletions ?? 0,
      // GitHub leaves the patch out for binary and very large files.
      patch: file.patch?.slice(0, MAX_PATCH_CHARS) ?? null,
    }));

  const pullSummary = (pull: PullRequest) => ({
    number: pull.number,
    title: pull.title,
    url: pull.html_url,
    state: pull.merged_at ? 'merged' : (pull.state ?? 'open'),
    draft: Boolean(pull.draft),
    author: pull.user?.login ?? 'Unknown',
    createdAt: pull.created_at ?? null,
    from: pull.head?.ref ?? null,
    into: pull.base?.ref ?? null,
  });

  // Before `/:id`, or "available" would be read as one.
  router.get('/available', async (req, res) => {
    const { userId } = currentUser(req);
    const { q, cursor: wanted } = parse(availableSchema, req.query);
    const { client, scope } = await accessFor(userId);
    // Without a connected account there is no list of "your" repositories to show.
    if (scope === 'public') {
      return res.json({ success: true, data: { connected: false, repositories: [] }, meta: { nextCursor: null } });
    }

    const all = await cached(`gh:${scope}:account-repos`, 60, async () => {
      const found = [];
      for (let n = 1; n <= ACCOUNT_PAGES; n++) {
        const batch = await client.listUserRepos(n);
        found.push(
          ...batch.map((info) => ({
            fullName: info.full_name,
            description: info.description ?? '',
            isPrivate: info.private,
            language: info.language,
          }))
        );
        if (batch.length < 100) break;
      }
      return found;
    });

    const needle = q.toLowerCase();
    const matches = all.filter((r) => `${r.fullName} ${r.description}`.toLowerCase().includes(needle));
    res.json({
      success: true,
      data: {
        connected: true,
        repositories: matches.slice((wanted - 1) * PAGE_SIZE, wanted * PAGE_SIZE),
        truncated: all.length === ACCOUNT_PAGES * 100,
      },
      meta: { nextCursor: matches.length > wanted * PAGE_SIZE ? String(wanted + 1) : null },
    });
  });

  router.get('/', async (req, res) => {
    const { userId } = currentUser(req);
    const [repositories, indexes] = await Promise.all([
      Repository.find({ userId }).sort({ pushedAt: -1 }),
      RepoIndex.find({ userId }),
    ]);
    const byName = new Map(indexes.map((i) => [`${i.owner}/${i.repo}`, i]));
    res.json({
      success: true,
      data: repositories.map((r) => view(r, byName.get(`${r.owner}/${r.repo}`))),
    });
  });

  router.post('/', async (req, res) => {
    const { userId } = currentUser(req);
    const { url } = parse(z.object({ url: z.string().min(3).max(300) }), req.body);
    const input = parseRepoUrl(url);
    const details = await snapshot(userId, input.owner, input.repo);

    const key = { userId, owner: details.owner, repo: details.repo };
    if (!(await Repository.exists(key)) && (await Repository.countDocuments({ userId })) >= MAX_REPOSITORIES) {
      throw badRequest(`You can connect up to ${MAX_REPOSITORIES} repositories`);
    }
    const account = await User.findById(userId).select('expiresAt');
    const repository = await Repository.findOneAndUpdate(
      key,
      { ...details, expiresAt: account?.expiresAt },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }
    );
    res.status(201).json({ success: true, data: view(repository, await indexOf(repository)) });
  });

  router.get('/:id', async (req, res) => {
    const { repository } = await open(req);
    res.json({ success: true, data: view(repository, await indexOf(repository)) });
  });

  router.post('/:id/sync', async (req, res) => {
    const { repository, owner, repo, key } = await open(req);
    const details = await snapshot(String(repository.userId), owner, repo);
    repository.set(details);
    await repository.save();
    // The next branch lookup must see the new commit.
    await cache.set(`${key}:ref:${details.defaultBranch}`, details.headSha, 60);
    res.json({ success: true, data: view(repository, await indexOf(repository)) });
  });

  router.delete('/:id', async (req, res) => {
    const { userId } = currentUser(req);
    const result = await Repository.deleteOne({ _id: objectId(req.params.id), userId });
    if (!result.deletedCount) throw notFound('Repository not found');
    res.json({ success: true });
  });

  router.get('/:id/branches', async (req, res) => {
    const { client, owner, repo, key } = await open(req);
    const branches = await cached(`${key}:branches`, 60, () => client.getBranches(owner, repo));
    res.json({ success: true, data: branches.map((b) => ({ name: b.name, sha: b.commit.sha })) });
  });

  router.get('/:id/commits', async (req, res) => {
    const { client, owner, repo, key, resolve } = await open(req);
    const { ref, cursor: wanted } = parse(commitsSchema, req.query);
    const sha = await resolve(ref);
    const commits = await cached(`${key}:commits:${sha}:${wanted}`, 3600, () =>
      client.getCommits(owner, repo, sha, wanted)
    );
    res.json({
      meta: { nextCursor: commits.length === PAGE_SIZE && wanted < 100 ? String(wanted + 1) : null },
      success: true,
      data: commits.map((c) => ({
        sha: c.sha,
        url: c.html_url,
        message: c.commit.message.slice(0, 500),
        author: c.author?.login ?? c.commit.author?.name ?? 'Unknown',
        date: c.commit.author?.date ?? null,
      })),
    });
  });

  router.get('/:id/commits/:sha', async (req, res) => {
    const { client, owner, repo, key } = await open(req);
    const sha = parse(shaSchema, req.params.sha);
    const commit = await cached(`${key}:commit:${sha}`, 3600, () => client.getCommit(owner, repo, sha));
    res.json({
      success: true,
      data: {
        sha: commit.sha,
        url: commit.html_url,
        message: commit.commit.message.slice(0, 5000),
        author: commit.author?.login ?? commit.commit.author?.name ?? 'Unknown',
        date: commit.commit.author?.date ?? null,
        additions: commit.stats?.additions ?? 0,
        deletions: commit.stats?.deletions ?? 0,
        files: changedFiles(commit.files),
        truncated: (commit.files?.length ?? 0) > MAX_CHANGED_FILES,
      },
    });
  });

  router.get('/:id/pulls', async (req, res) => {
    const { client, owner, repo, key } = await open(req);
    const { state, cursor: wanted } = parse(pullsSchema, req.query);
    const pulls = await cached(`${key}:pulls:${state}:${wanted}`, 60, () =>
      client.listPulls(owner, repo, state, wanted)
    );
    res.json({
      success: true,
      data: pulls.map(pullSummary),
      meta: { nextCursor: pulls.length === PAGE_SIZE && wanted < 100 ? String(wanted + 1) : null },
    });
  });

  router.get('/:id/pulls/:number', async (req, res) => {
    const { client, owner, repo, key } = await open(req);
    const number = parse(z.coerce.number().int().min(1).max(99_999_999), req.params.number);
    const detail = await cached(`${key}:pull:${number}`, 60, async () => {
      const [pull, files] = await Promise.all([
        client.getPull(owner, repo, number),
        client.getPullFiles(owner, repo, number),
      ]);
      return { pull, files };
    });
    res.json({
      success: true,
      data: {
        ...pullSummary(detail.pull),
        body: detail.pull.body?.slice(0, 20_000) ?? '',
        commits: detail.pull.commits ?? 0,
        additions: detail.pull.additions ?? 0,
        deletions: detail.pull.deletions ?? 0,
        changedFiles: detail.pull.changed_files,
        files: changedFiles(detail.files),
        truncated: detail.pull.changed_files > MAX_CHANGED_FILES,
      },
    });
  });

  router.get('/:id/tree', async (req, res) => {
    const { client, owner, repo, key, resolve } = await open(req);
    const sha = await resolve(parse(querySchema, req.query).ref);
    const entries = await cached(`${key}:tree:${sha}`, 3600, async () =>
      (await client.getTree(owner, repo, sha))
        .filter((e) => e.type === 'blob' || e.type === 'tree')
        .slice(0, MAX_TREE_ENTRIES)
        .map((e) => ({ path: e.path, type: e.type, size: e.size ?? 0 }))
    );
    res.json({ success: true, data: { sha, entries, truncated: entries.length === MAX_TREE_ENTRIES } });
  });

  router.get('/:id/file', async (req, res) => {
    const { client, owner, repo, resolve } = await open(req);
    const { ref, path } = parse(fileSchema, req.query);
    const sha = await resolve(ref);
    const content = await client.getFile(owner, repo, sha, path);
    const binary = content.includes('\u0000');

    res.json({
      success: true,
      data: {
        path,
        sha,
        language: languageOf(path) ?? 'text',
        binary,
        truncated: content.length > MAX_FILE_BYTES,
        content: binary ? '' : content.slice(0, MAX_FILE_BYTES),
        url: `https://github.com/${owner}/${repo}/blob/${sha}/${path.split('/').map(encodeURIComponent).join('/')}`,
      },
    });
  });

  router.get('/:id/readme', async (req, res) => {
    const { client, owner, repo, key } = await open(req);
    const readme = await cached(`${key}:readme`, 300, async () => ({
      text: (await client.getReadme(owner, repo))?.slice(0, MAX_FILE_BYTES) ?? null,
    }));
    res.json({ success: true, data: { content: readme.text } });
  });

  return router;
};
