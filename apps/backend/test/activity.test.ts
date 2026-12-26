/** The activity feed is built from real records and shows each person only their own. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { AiGateway } from '../src/ai/usage';
import { createApp } from '../src/app';
import { loadEnv } from '../src/config/env';
import { createInlineQueue } from '../src/queue/indexQueue';
import { RetrieverStore } from '../src/rag/store';
import { silentRealtime } from '../src/realtime/events';
import { MemoryCache } from '../src/services/cache';
import { runTrackedIndex } from '../src/services/jobs';
import { createTokens } from '../src/services/tokens';
import { FakeAi, fakeGitHub } from './fakes';

const MONGO = (process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/devplatform_test') + '_activity';

const env = loadEnv({
  NODE_ENV: 'test',
  MONGODB_URI: MONGO,
  JWT_ACCESS_SECRET: 'test-access-secret',
  JWT_REFRESH_SECRET: 'test-refresh-secret',
});
const cache = new MemoryCache();
const ai = new AiGateway(new FakeAi(), cache, env);
const queue = createInlineQueue(
  (id, attempt, jobId) => runTrackedIndex(id, attempt, jobId, { env, github: fakeGitHub, ai, realtime: silentRealtime }),
  { retryDelayMs: 1 }
);
let server: Server;
let base: string;

before(async () => {
  assert.match(new URL(MONGO).pathname, /test/, 'Refusing to run against a non-test database');
  await mongoose.connect(MONGO, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  server = createServer(
    createApp({
      env, cache, ai, queue,
      realtime: silentRealtime,
      tokens: createTokens(env),
      github: fakeGitHub,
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
  const json = (await response.json()) as { data?: any };
  return { status: response.status, data: json.data };
};

let count = 0;
const ids = new Map<string, string>();
const register = async (name: string) => {
  const res = await call('POST', '/auth/register', undefined, {
    name, email: `activity${++count}@example.com`, password: 'correct-horse',
  });
  ids.set(res.data.accessToken, res.data.user.id);
  return res.data.accessToken as string;
};

const titles = async (token: string): Promise<string[]> =>
  (await call('GET', '/activity', token)).data.map((item: { title: string }) => item.title);

describe('activity feed', () => {
  it('needs a session and starts empty', async () => {
    assert.equal((await call('GET', '/activity')).status, 401);
    assert.deepEqual(await titles(await register('New Person')), []);
  });

  it('lists what happened, newest first, and nothing from strangers', async () => {
    const owner = await register('Ada Owner');
    const [board] = (await call('GET', '/boards', owner)).data;
    const task = (await call('POST', `/boards/${board.id}/tasks`, owner, { title: 'Write docs' })).data;
    await call('POST', '/indexes', owner, { url: 'acme/widgets' });
    await queue.close();
    await call('PATCH', `/tasks/${task._id}`, owner, { status: 'done' });

    assert.deepEqual(await titles(owner), [
      'Completed “Write docs”',
      'Indexed acme/widgets',
      'You added “Write docs”',
    ]);
    assert.deepEqual(await titles(await register('Stranger')), []);
  });

  it('names teammates on shared boards and forgets a board that was left', async () => {
    const owner = await register('Grace Owner');
    const guest = await register('Linus Guest');
    const [board] = (await call('GET', '/boards', owner)).data;
    const joined = (await call('POST', '/boards/join', guest, { code: board.invite.code })).data;
    await call('POST', `/boards/${joined.id}/tasks`, guest, { title: 'From the guest' });

    assert.deepEqual(await titles(owner), ['Linus Guest added “From the guest”', 'Linus Guest joined']);
    assert.ok((await titles(guest)).includes('You added “From the guest”'));

    assert.equal((await call('DELETE', `/boards/${board.id}/members/${ids.get(guest)}`, guest)).status, 200);
    assert.deepEqual(await titles(guest), []);
  });
});
