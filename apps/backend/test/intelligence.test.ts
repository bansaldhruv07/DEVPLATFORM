/** Incremental indexing, file-focused questions, documents and issue analysis. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose, { Types } from 'mongoose';
import { AiGateway } from '../src/ai/usage';
import { createApp } from '../src/app';
import { loadEnv } from '../src/config/env';
import { Analysis } from '../src/models/Analysis';
import { Chunk } from '../src/models/Chunk';
import { RepoIndex } from '../src/models/RepoIndex';
import { createInlineQueue, IndexQueue } from '../src/queue/indexQueue';
import { runIndex } from '../src/rag/indexer';
import { RetrieverStore } from '../src/rag/store';
import { silentRealtime } from '../src/realtime/events';
import { MemoryCache } from '../src/services/cache';
import { GitHubApi, parseIssueUrl } from '../src/services/github';
import { createTokens } from '../src/services/tokens';
import { FakeAi, FILES, fakeGitHub } from './fakes';

const MONGO = (process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/devplatform_test') + '_intelligence';

const env = loadEnv({
  NODE_ENV: 'test',
  MONGODB_URI: MONGO,
  JWT_ACCESS_SECRET: 'test-access-secret',
  JWT_REFRESH_SECRET: 'test-refresh-secret',
});
const cache = new MemoryCache();
const model = new FakeAi();
const ai = new AiGateway(model, cache, env);
let queue: IndexQueue;
let server: Server;
let base: string;

before(async () => {
  assert.match(new URL(MONGO).pathname, /test/, 'Refusing to run against a non-test database');
  await mongoose.connect(MONGO, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  queue = createInlineQueue((id, attempt) =>
    runIndex(id, { env, github: fakeGitHub, ai, realtime: silentRealtime }, attempt)
  );
  server = createServer(
    createApp({
      env, cache, ai, queue,
      tokens: createTokens(env),
      github: fakeGitHub,
      realtime: silentRealtime,
      retrievers: new RetrieverStore(),
    })
  );
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(async () => {
  server?.close();
  if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

const call = async (method: string, path: string, token?: string, body?: unknown) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  const json = response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null;
  return { status: response.status, text, data: json?.data };
};

const events = (text: string) =>
  text.trim().split('\n\n').map((block) => {
    const [event, data] = block.split('\n');
    return { event: event.slice(7), data: JSON.parse(data.slice(6)) };
  });

let count = 0;
const register = async () => {
  const res = await call('POST', '/auth/register', undefined, {
    name: 'Dev', email: `intel${++count}@example.com`, password: 'correct-horse',
  });
  return res.data.accessToken as string;
};

describe('incremental indexing', () => {
  const measure = async (indexId: string, files: Record<string, string>) => {
    const downloads: string[] = [];
    let embedded = 0;
    const github: GitHubApi = {
      ...fakeGitHub,
      getTree: async () =>
        Object.entries(files).map(([path, content]) => ({
          path, type: 'blob' as const, size: content.length, sha: `${content.length}:${content}`,
        })),
      getFile: async (_o, _r, _s, path) => {
        downloads.push(path);
        return files[path];
      },
    };
    const counting = new AiGateway(
      Object.assign(new FakeAi(), {
        embed: async (texts: string[]) => {
          embedded += texts.length;
          return texts.map(() => [1, 0]);
        },
      }),
      cache,
      env
    );
    await runIndex(indexId, { env, github, ai: counting, realtime: silentRealtime });
    return { downloads, embedded, index: (await RepoIndex.findById(indexId))! };
  };

  it('downloads and embeds only what changed', async () => {
    const index = await RepoIndex.create({ userId: new Types.ObjectId(), owner: 'acme', repo: 'inc' });
    const files: Record<string, string> = {
      'src/a.ts': 'export const a = 1;',
      'src/b.ts': 'export const b = 2;',
    };

    const first = await measure(index.id, files);
    assert.deepEqual(first.downloads.sort(), ['src/a.ts', 'src/b.ts']);
    assert.equal(first.embedded, 2);

    const second = await measure(index.id, files);
    assert.deepEqual(second.downloads, []);
    assert.equal(second.embedded, 0);
    assert.equal(second.index.reusedFiles, 2);
    assert.equal(second.index.chunkCount, 2);
    assert.equal(second.index.status, 'ready');

    const third = await measure(index.id, { ...files, 'src/b.ts': 'export const b = 3000;' });
    assert.deepEqual(third.downloads, ['src/b.ts']);
    assert.equal(third.embedded, 1);
    const stored = await Chunk.find({ indexId: index.id, path: 'src/b.ts' });
    assert.equal(stored[0].content, 'export const b = 3000;');
  });

  it('drops files that were removed', async () => {
    const index = await RepoIndex.create({ userId: new Types.ObjectId(), owner: 'acme', repo: 'del' });
    await measure(index.id, { 'a.ts': 'const a = 1;', 'b.ts': 'const b = 1;' });
    await measure(index.id, { 'a.ts': 'const a = 1;' });
    assert.deepEqual(await Chunk.distinct('path', { indexId: index.id }), ['a.ts']);
  });
});

describe('analyses', () => {
  let token: string;
  let indexId: string;

  before(async () => {
    token = await register();
    const res = await call('POST', '/indexes', token, { url: 'acme/sample' });
    indexId = res.data.id;
    await queue.close();
  });

  it('answers about a chosen file, putting it first', async () => {
    const res = await call('POST', `/indexes/${indexId}/ask`, token, {
      question: 'Where is refreshSession defined?',
      focusPath: 'src/chart.ts',
    });
    const [retrieval] = events(res.text);
    assert.equal(retrieval.data.sources[0].path, 'src/chart.ts');
    assert.ok(retrieval.data.sources.some((s: { path: string }) => s.path === 'src/auth.ts'));
    assert.match(model.prompts.at(-1)!, /about the file "src\/chart\.ts"/);
  });

  it('writes a document from the code and keeps it', async () => {
    const res = await call('POST', `/analyses/documents/${indexId}`, token, { kind: 'architecture' });
    const stream = events(res.text);
    assert.equal(stream[0].event, 'sources');
    const done = stream.at(-1)!;
    assert.equal(done.event, 'done');

    const saved = (await call('GET', `/analyses/${done.data.id}`, token)).data;
    assert.equal(saved.title, 'Architecture overview');
    assert.match(saved.content, /Sessions are renewed/);
    assert.match(model.prompts.at(-1)!, /Indexed files:[\s\S]*src\/auth\.ts/);
  });

  const analysed = {
    title: 'Refresh fails',
    likelyCause: 'verify() is wrong',
    confidence: 'medium',
    files: [{ path: 'src/auth.ts', reason: 'defines it' }, { path: 'src/ghost.ts', reason: 'made up' }],
    steps: ['Add a test'],
    risks: [],
  };

  it('analyses an issue link and drops invented files', async () => {
    model.nextJson = analysed;
    const res = await call('POST', `/analyses/issues/${indexId}`, token, {
      url: 'https://github.com/acme/sample/issues/7',
    });
    assert.equal(res.status, 201, res.text);
    assert.equal(res.data.title, 'Sessions are not refreshed');
    assert.deepEqual(res.data.issue.files.map((f: { path: string }) => f.path), ['src/auth.ts']);
  });

  it('accepts a description, and refuses another repository’s issue or empty input', async () => {
    model.nextJson = analysed;
    const described = await call('POST', `/analyses/issues/${indexId}`, token, {
      text: 'Signing in works but refreshing fails',
    });
    assert.equal(described.status, 201, described.text);
    for (const body of [{ url: 'https://github.com/other/repo/issues/1' }, {}, { text: 'short' }]) {
      const res = await call('POST', `/analyses/issues/${indexId}`, token, body);
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    assert.equal(parseIssueUrl('https://github.com/a/b/issues/3#issuecomment-1').number, 3);
  });

  it('keeps analyses private and removes them with the index', async () => {
    const [first] = (await call('GET', '/analyses', token)).data;
    const other = await register();
    assert.equal((await call('GET', `/analyses/${first.id}`, other)).status, 404);
    assert.equal((await call('DELETE', `/analyses/${first.id}`, other)).status, 404);
    assert.equal((await call('POST', `/analyses/documents/${indexId}`, other, { kind: 'readme' })).status, 404);

    await call('DELETE', `/indexes/${indexId}`, token);
    assert.equal(await Analysis.countDocuments({ indexId }), 0);
    assert.ok(FILES['src/auth.ts']);
  });
});
