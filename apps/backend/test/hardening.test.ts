/** Sessions, job retries, readiness and fail-closed limits, against a test database. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';
import mongoose, { Types } from 'mongoose';
import { AiGateway } from '../src/ai/usage';
import { createApp } from '../src/app';
import { loadEnv } from '../src/config/env';
import { RepoIndex } from '../src/models/RepoIndex';
import { Session } from '../src/models/Session';
import { createInlineQueue } from '../src/queue/indexQueue';
import { failStaleIndexes, IndexError, runIndex } from '../src/rag/indexer';
import { RetrieverStore } from '../src/rag/store';
import { silentRealtime } from '../src/realtime/events';
import { MemoryCache } from '../src/services/cache';
import { notFound } from '../src/lib/errors';
import { ROTATION_GRACE_MS } from '../src/services/sessions';
import { createTokens } from '../src/services/tokens';
import { FakeAi, fakeGitHub } from './fakes';

const MONGO = (process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/devplatform_test') + '_hardening';

const env = loadEnv({
  NODE_ENV: 'test',
  MONGODB_URI: MONGO,
  JWT_ACCESS_SECRET: 'test-access-secret',
  JWT_REFRESH_SECRET: 'test-refresh-secret',
});
const tokens = createTokens(env);
const cache = new MemoryCache();
const ai = new AiGateway(new FakeAi(), cache, env);

/** A cache that behaves like Redis during an outage. */
class DownCache extends MemoryCache {
  async ping() {
    return false;
  }
  async increment() {
    return null;
  }
}

const serve = async (overrides: Partial<Parameters<typeof createApp>[0]> = {}) => {
  const app = createApp({
    env, cache, ai, tokens,
    github: fakeGitHub,
    realtime: silentRealtime,
    queue: createInlineQueue(async () => {}),
    retrievers: new RetrieverStore(),
    ...overrides,
  });
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
};

let server: Server;
let base: string;

before(async () => {
  assert.match(new URL(MONGO).pathname, /test/, 'Refusing to run against a non-test database');
  await mongoose.connect(MONGO, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  ({ server, url: base } = await serve());
});

after(async () => {
  server?.close();
  if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

const call = async (
  path: string,
  { method = 'POST', cookie, token, body }: { method?: string; cookie?: string; token?: string; body?: unknown } = {}
) => {
  const response = await fetch(`${base}/api/v1${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = response.status === 204 ? null : await response.json();
  return {
    status: response.status,
    data: (json as { data?: any } | null)?.data,
    cookie: response.headers.getSetCookie()[0]?.split(';')[0],
  };
};

let people = 0;
const register = async () => {
  const email = `session${++people}@example.com`;
  const res = await call('/auth/register', { body: { name: 'Sam', email, password: 'correct-horse' } });
  assert.equal(res.status, 201);
  return { email, cookie: res.cookie!, token: res.data.accessToken as string };
};

const sessionId = (accessToken: string) => (jwt.decode(accessToken) as { sid: string }).sid;

describe('refresh sessions', () => {
  it('stores only a hash of the refresh token', async () => {
    const { cookie, token } = await register();
    const session = await Session.findById(sessionId(token)).lean();
    const raw = cookie.split('=')[1];
    assert.equal(JSON.stringify(session).includes(raw), false);
    assert.equal(session!.tokenHash.length, 64);
  });

  it('gives a new refresh token on every refresh', async () => {
    const { cookie } = await register();
    const next = await call('/auth/refresh', { cookie });
    assert.equal(next.status, 200);
    assert.notEqual(next.cookie, cookie);
    assert.equal((await call('/auth/refresh', { cookie: next.cookie })).status, 200);
  });

  it('tolerates a second tab using the old token at the same moment', async () => {
    const { cookie } = await register();
    const [a, b] = await Promise.all([
      call('/auth/refresh', { cookie }),
      call('/auth/refresh', { cookie }),
    ]);
    assert.deepEqual([a.status, b.status], [200, 200]);
    assert.equal([a.cookie, b.cookie].filter(Boolean).length, 1, 'only one request rotates');
  });

  it('ends the session when a replaced token is reused later', async () => {
    const { cookie, token } = await register();
    const next = await call('/auth/refresh', { cookie });
    await Session.updateOne(
      { _id: sessionId(token) },
      { rotatedAt: new Date(Date.now() - ROTATION_GRACE_MS - 1000) }
    );

    assert.equal((await call('/auth/refresh', { cookie })).status, 401);
    // The newer token is dead too: whoever holds it has to sign in again.
    assert.equal((await call('/auth/refresh', { cookie: next.cookie })).status, 401);
  });

  it('does not let use extend a session past its absolute end', async () => {
    const { cookie, token } = await register();
    await Session.updateOne({ _id: sessionId(token) }, { expiresAt: new Date(Date.now() - 1000) });
    assert.equal((await call('/auth/refresh', { cookie })).status, 401);
  });

  it('signs out one device, or all of them', async () => {
    const first = await register();
    const login = () =>
      call('/auth/login', { body: { email: first.email, password: 'correct-horse' } });
    const second = await login();
    const third = await login();

    await call('/auth/logout', { cookie: second.cookie });
    assert.equal((await call('/auth/refresh', { cookie: second.cookie })).status, 401);
    assert.equal((await call('/auth/refresh', { cookie: third.cookie })).status, 200);

    const list = await call('/auth/sessions', { method: 'GET', token: first.token });
    assert.equal(list.data.length, 2);
    assert.equal(list.data.filter((s: { current: boolean }) => s.current).length, 1);

    await call('/auth/logout-all', { token: first.token });
    assert.equal((await call('/auth/refresh', { cookie: first.cookie })).status, 401);
    assert.equal(await Session.countDocuments({ _id: sessionId(first.token) }), 0);
  });

  it('will not let one user end another user’s session', async () => {
    const [mine, theirs] = [await register(), await register()];
    const res = await call(`/auth/sessions/${sessionId(theirs.token)}`, {
      method: 'DELETE',
      token: mine.token,
    });
    assert.equal(res.status, 404);
  });

  it('rejects tokens made for another purpose or without an issuer', async () => {
    const forged = jwt.sign({ userId: new Types.ObjectId().toString() }, env.JWT_ACCESS_SECRET);
    assert.equal((await call('/auth/sessions', { method: 'GET', token: forged })).status, 401);

    const refresh = tokens.signRefresh({ userId: 'x', version: 0, sid: 'y', jti: 'z' });
    assert.equal((await call('/auth/sessions', { method: 'GET', token: refresh })).status, 401);
  });
});

describe('indexing retries', () => {
  const newIndex = (repo: string) =>
    RepoIndex.create({ userId: new Types.ObjectId(), owner: 'acme', repo });

  const run = async (repo: string, github: typeof fakeGitHub) => {
    const index = await newIndex(repo);
    const attempts: number[] = [];
    const queue = createInlineQueue(
      (id, attempt) => {
        attempts.push(attempt.number);
        return runIndex(id, { env, github, ai, realtime: silentRealtime }, attempt);
      },
      { retryDelayMs: 1 }
    );
    await queue.enqueue(index.id);
    await queue.close();
    return { attempts, index: (await RepoIndex.findById(index.id))! };
  };

  it('runs a temporary failure again and succeeds', async () => {
    let calls = 0;
    const { attempts, index } = await run('flaky', {
      ...fakeGitHub,
      getCommitSha: async () => {
        if (++calls < 3) throw new Error('socket hang up');
        return 'abc123';
      },
    });
    assert.deepEqual(attempts, [1, 2, 3]);
    assert.equal(index.status, 'ready');
    assert.equal(index.attempts, 3);
    assert.equal(index.error, undefined);
  });

  it('gives up after the last attempt and says so', async () => {
    const { attempts, index } = await run('broken', {
      ...fakeGitHub,
      getTree: async () => {
        throw new Error('socket hang up');
      },
    });
    assert.deepEqual(attempts, [1, 2, 3]);
    assert.equal(index.status, 'failed');
    assert.match(index.error!, /Indexing failed/);
  });

  it('does not repeat a failure that cannot change', async () => {
    const { attempts, index } = await run('gone', {
      ...fakeGitHub,
      getRepo: async () => {
        throw notFound('Not found on GitHub. Is it public?');
      },
    });
    assert.deepEqual(attempts, [1]);
    assert.equal(index.status, 'failed');
    assert.match(index.error!, /Not found/);
  });

  it('reports whether a failure is worth retrying', async () => {
    const index = await newIndex('direct');
    await assert.rejects(
      runIndex(index.id, {
        env, ai, realtime: silentRealtime,
        github: { ...fakeGitHub, getTree: async () => [] },
      }),
      (error: IndexError) => error instanceof IndexError && error.retryable === false
    );
  });

  it('fails jobs that stopped reporting, but not recent ones', async () => {
    const [old, recent] = [await newIndex('old'), await newIndex('recent')];
    await RepoIndex.collection.updateOne(
      { _id: old._id },
      { $set: { updatedAt: new Date(Date.now() - 60 * 60 * 1000) } }
    );
    await failStaleIndexes(30 * 60 * 1000);
    assert.equal((await RepoIndex.findById(old.id))!.status, 'failed');
    assert.equal((await RepoIndex.findById(recent.id))!.status, 'queued');
  });
});

describe('readiness and limits during a cache outage', () => {
  const get = async (url: string) => {
    const res = await fetch(url);
    return { status: res.status, body: (await res.json()) as Record<string, string> };
  };

  it('reports ready when the database and cache respond', async () => {
    const res = await get(`${base}/ready`);
    assert.equal(res.status, 200);
    assert.equal(res.body.cache, 'memory');
  });

  it('is not ready, but still alive, when the cache is down', async () => {
    const down = await serve({ cache: new DownCache() });
    assert.equal((await get(`${down.url}/ready`)).status, 503);
    assert.equal((await get(`${down.url}/health`)).status, 200);
    down.server.close();
  });

  it('refuses sign-in attempts in production but allows them in development', async () => {
    const attempt = async (nodeEnv: 'production' | 'development') => {
      const down = await serve({ cache: new DownCache(), env: { ...env, NODE_ENV: nodeEnv } });
      const res = await fetch(`${down.url}/api/v1/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'nobody@example.com', password: 'wrong-password' }),
      });
      down.server.close();
      return res.status;
    };
    assert.equal(await attempt('production'), 503);
    assert.equal(await attempt('development'), 401);
  });
});
