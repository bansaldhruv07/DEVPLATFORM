/**
 * API tests against a real MongoDB, with the model, GitHub and Redis faked.
 * They use their own database and drop it afterwards.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { AiGateway } from '../src/ai/usage';
import { createApp } from '../src/app';
import { loadEnv } from '../src/config/env';
import { createInlineQueue, IndexQueue } from '../src/queue/indexQueue';
import { runIndex } from '../src/rag/indexer';
import { RetrieverStore } from '../src/rag/store';
import { silentRealtime } from '../src/realtime/events';
import { MemoryCache } from '../src/services/cache';
import { createTokens } from '../src/services/tokens';
import { FakeAi, fakeGitHub } from './fakes';

const MONGO = process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/devplatform_test';

const env = loadEnv({
  NODE_ENV: 'test',
  MONGODB_URI: MONGO,
  JWT_ACCESS_SECRET: 'test-access-secret',
  JWT_REFRESH_SECRET: 'test-refresh-secret',
  CLIENT_URL: 'https://app.example.com',
  AI_DEMO_DAILY_LIMIT: '2',
});

const model = new FakeAi();
const cache = new MemoryCache();
const ai = new AiGateway(model, cache, env);
let queue: IndexQueue;
let server: Server;
let base: string;

before(async () => {
  assert.match(new URL(MONGO).pathname, /test/, 'Refusing to run against a non-test database');
  await mongoose.connect(MONGO, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

  queue = createInlineQueue(
    (id, attempt) => runIndex(id, { env, github: fakeGitHub, ai, realtime: silentRealtime }, attempt),
    { retryDelayMs: 1 }
  );
  const app = createApp({
    env, cache, ai, queue,
    github: fakeGitHub,
    tokens: createTokens(env),
    realtime: silentRealtime,
    retrievers: new RetrieverStore(),
  });
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(async () => {
  await queue?.close();
  server?.close();
  if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

interface Session {
  token: string;
  cookie: string;
  userId: string;
}

const call = async (
  method: string,
  path: string,
  options: { session?: Session; body?: unknown; cookie?: string; headers?: Record<string, string> } = {}
) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(options.session ? { Authorization: `Bearer ${options.session.token}` } : {}),
      ...(options.cookie ? { Cookie: options.cookie } : {}),
      ...options.headers,
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  const json = response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null;
  return {
    status: response.status,
    headers: response.headers,
    text,
    data: json?.data,
    body: json,
    cookie: response.headers.getSetCookie()[0]?.split(';')[0] ?? '',
  };
};

let counter = 0;
const signUp = async (): Promise<Session> => {
  const res = await call('POST', '/auth/register', {
    body: { name: 'Test Person', email: `person${++counter}@example.com`, password: 'correct-horse' },
  });
  assert.equal(res.status, 201, res.text);
  return { token: res.data.accessToken, cookie: res.cookie, userId: res.data.user.id };
};

const events = (text: string) =>
  text.trim().split('\n\n').map((block) => {
    const [event, data] = block.split('\n');
    return { event: event.slice(7), data: JSON.parse(data.slice(6)) };
  });

describe('authentication', () => {
  it('sets an HTTP-only cookie and never returns the password', async () => {
    const res = await call('POST', '/auth/register', {
      body: { name: 'Ada', email: 'ADA@example.com', password: 'correct-horse' },
    });
    const setCookie = res.headers.getSetCookie()[0];
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    assert.equal(res.data.user.email, 'ada@example.com');
    assert.equal(res.text.includes('password'), false);
  });

  it('rejects weak passwords and duplicate emails', async () => {
    const weak = await call('POST', '/auth/register', {
      body: { name: 'Ada', email: 'b@example.com', password: 'short' },
    });
    assert.equal(weak.status, 400);
    const again = await call('POST', '/auth/register', {
      body: { name: 'Ada', email: 'ada@example.com', password: 'correct-horse' },
    });
    assert.equal(again.status, 409);
  });

  it('rejects objects where strings are expected (query injection)', async () => {
    const res = await call('POST', '/auth/login', {
      body: { email: { $ne: null }, password: 'x' },
    });
    assert.equal(res.status, 400);
  });

  it('gives the same answer for a wrong password and an unknown account', async () => {
    const a = await call('POST', '/auth/login', { body: { email: 'ada@example.com', password: 'wrong-pass' } });
    const b = await call('POST', '/auth/login', { body: { email: 'nobody@example.com', password: 'wrong-pass' } });
    assert.equal(a.status, 401);
    assert.equal(a.body.message, b.body.message);
  });

  it('revokes refresh tokens on logout', async () => {
    const session = await signUp();
    assert.equal((await call('POST', '/auth/refresh', { cookie: session.cookie })).status, 200);
    await call('POST', '/auth/logout', { cookie: session.cookie });
    assert.equal((await call('POST', '/auth/refresh', { cookie: session.cookie })).status, 401);
  });

  it('treats a visitor without a cookie as signed out, not as an error', async () => {
    assert.equal((await call('POST', '/auth/refresh')).status, 204);
    assert.equal((await call('POST', '/auth/refresh', { cookie: 'dp_refresh=forged' })).status, 401);
  });

  it('protects every feature route', async () => {
    for (const path of ['/boards', '/indexes', '/reviews', '/insights']) {
      assert.equal((await call('GET', path)).status, 401, path);
    }
  });

  it('only allows listed origins', async () => {
    const ok = await call('GET', '/boards', { headers: { Origin: 'https://app.example.com' } });
    const bad = await call('GET', '/boards', { headers: { Origin: 'https://evil.vercel.app' } });
    assert.equal(ok.headers.get('access-control-allow-origin'), 'https://app.example.com');
    assert.equal(bad.headers.get('access-control-allow-origin'), null);
  });
});

describe('boards and tasks', () => {
  it('hides a board and its tasks from non-members', async () => {
    const [owner, stranger] = [await signUp(), await signUp()];
    const [board] = (await call('GET', '/boards', { session: owner })).data;
    const task = (await call('POST', `/boards/${board.id}/tasks`, { session: owner, body: { title: 'Private' } })).data;

    const attempts = [
      call('GET', `/boards/${board.id}`, { session: stranger }),
      call('POST', `/boards/${board.id}/tasks`, { session: stranger, body: { title: 'x' } }),
      call('PATCH', `/tasks/${task._id}`, { session: stranger, body: { title: 'taken' } }),
      call('DELETE', `/tasks/${task._id}`, { session: stranger }),
    ];
    for (const attempt of await Promise.all(attempts)) assert.equal(attempt.status, 404);
  });

  it('lets someone join with the invite code', async () => {
    const [owner, guest] = [await signUp(), await signUp()];
    const [board] = (await call('GET', '/boards', { session: owner })).data;
    const joined = await call('POST', '/boards/join', { session: guest, body: { code: board.invite.code } });
    assert.equal(joined.data.memberCount, 2);
    assert.equal((await call('GET', `/boards/${board.id}`, { session: guest })).status, 200);
  });

  it('refuses to change protected fields', async () => {
    const owner = await signUp();
    const [board] = (await call('GET', '/boards', { session: owner })).data;
    const task = (await call('POST', `/boards/${board.id}/tasks`, { session: owner, body: { title: 'A' } })).data;
    const res = await call('PATCH', `/tasks/${task._id}`, {
      session: owner,
      body: { createdBy: '0'.repeat(24) },
    });
    assert.equal(res.status, 400);
  });

  it('orders tasks, records completion and renumbers crowded columns', async () => {
    const owner = await signUp();
    const [board] = (await call('GET', '/boards', { session: owner })).data;
    const add = async (title: string) =>
      (await call('POST', `/boards/${board.id}/tasks`, { session: owner, body: { title } })).data;
    const [a, b, c] = [await add('a'), await add('b'), await add('c')];
    assert.deepEqual([a.order, b.order, c.order], [0, 1, 2]);

    const done = await call('PATCH', `/tasks/${a._id}`, { session: owner, body: { status: 'done' } });
    assert.ok(done.data.completedAt);

    const moved = await call('PATCH', `/tasks/${c._id}`, { session: owner, body: { order: b.order + 1e-9 } });
    assert.equal(moved.body.meta.renumbered.length, 2);
    assert.equal(moved.data.order, 1);
  });
});

describe('repository intelligence', () => {
  let session: Session;
  let indexId: string;

  before(async () => {
    session = await signUp();
    const res = await call('POST', '/indexes', { session, body: { url: 'https://github.com/acme/sample' } });
    assert.equal(res.status, 202, res.text);
    indexId = res.data.id;
    await queue.close(); // Wait for the background job.
  });

  it('indexes source files and skips dependencies', async () => {
    const { data } = await call('GET', `/indexes/${indexId}`, { session });
    assert.equal(data.status, 'ready');
    assert.equal(data.mode, 'hybrid');
    assert.equal(data.fileCount, 3);
  });

  it('streams sources first, then the answer', async () => {
    const res = await call('POST', `/indexes/${indexId}/ask`, {
      session,
      body: { question: 'Where is refreshSession defined?' },
    });
    const stream = events(res.text);
    assert.deepEqual(stream.map((e) => e.event), ['retrieval', 'token', 'token', 'done']);
    const [first] = stream[0].data.sources;
    assert.equal(first.path, 'src/auth.ts');
    assert.match(first.url, /blob\/abc123\/src\/auth\.ts#L1-L3$/);
    assert.match(model.prompts.at(-1)!, /<source id="1" path="src\/auth\.ts"/);
  });

  it('keeps indexes private to their owner', async () => {
    const other = await signUp();
    assert.equal((await call('GET', `/indexes/${indexId}`, { session: other })).status, 404);
    const ask = await call('POST', `/indexes/${indexId}/ask`, { session: other, body: { question: 'secrets?' } });
    assert.equal(ask.status, 404);
  });

  it('only lets the planner cite files that were retrieved', async () => {
    model.nextJson = {
      tasks: [{ title: 'Harden sessions', description: 'd', priority: 'high', estimateHours: 3.3, files: ['src/auth.ts', 'src/invented.ts'] }],
    };
    const res = await call('POST', '/planner', {
      session,
      body: { goal: 'Make refreshSession reject expired tokens', indexId },
    });
    assert.deepEqual(res.data.tasks[0].files, ['src/auth.ts']);
    assert.equal(res.data.tasks[0].estimateHours, 3.5);

    const [board] = (await call('GET', '/boards', { session })).data;
    const added = await call('POST', `/boards/${board.id}/tasks/bulk`, {
      session,
      body: { origin: 'planner', tasks: res.data.tasks },
    });
    assert.equal(added.status, 201, added.text);
  });

  it('reviews a diff and drops findings that point nowhere', async () => {
    const finding = { severity: 'critical', category: 'security', title: 'eval on input', explanation: 'e', suggestion: 's' };
    model.nextJson = {
      summary: 'Adds eval.',
      findings: [{ ...finding, file: 'src/a.ts', line: 2 }, { ...finding, file: 'src/ghost.ts', line: 2 }],
    };
    const res = await call('POST', '/reviews', { session, body: { url: 'https://github.com/a/b/pull/1' } });
    assert.equal(res.status, 201, res.text);
    assert.equal(res.data.findings.length, 1);
    assert.equal(res.data.stats.discarded, 1);
    assert.equal(res.data.verdict, 'request_changes');
    const saved = await call('GET', `/reviews/${res.data.id}`, { session });
    assert.equal(saved.data.files[0].path, 'src/a.ts');
  });

  it('reports real usage on the insights page', async () => {
    const { data } = await call('GET', '/insights', { session });
    assert.ok(data.ai.calls >= 3);
    assert.equal(data.ai.errorRate, 0);
    assert.equal(data.workspace.repositories, 1);
    assert.equal(data.ai.daily.length, 14);
  });

  it('scores a repository', async () => {
    const res = await call('POST', '/repos/health', { session, body: { url: 'acme/sample' } });
    assert.equal(res.status, 200, res.text);
    assert.ok(res.data.health.overall > 0);
    assert.equal('readme' in res.data, false);
  });
});

describe('demo accounts', () => {
  it('come with sample data and a tight AI limit', async () => {
    const res = await call('POST', '/auth/demo');
    const demo = { token: res.data.accessToken, cookie: res.cookie, userId: res.data.user.id };
    const [board] = (await call('GET', '/boards', { session: demo })).data;
    assert.ok((await call('GET', `/boards/${board.id}`, { session: demo })).data.tasks.length >= 6);

    const explain = () => call('POST', '/code/explain', { session: demo, body: { code: 'let a = 1' } });
    assert.equal((await explain()).status, 200);
    assert.equal((await explain()).status, 200);
    const limited = await explain();
    assert.equal(limited.status, 429);
    assert.equal(limited.body.code, 'quota');
  });
});
