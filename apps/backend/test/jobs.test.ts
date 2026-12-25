/** Job history, retries from the interface and notifications. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { AiGateway } from '../src/ai/usage';
import { createApp } from '../src/app';
import { loadEnv } from '../src/config/env';
import { createInlineQueue, IndexQueue } from '../src/queue/indexQueue';
import { RetrieverStore } from '../src/rag/store';
import { Realtime, silentRealtime } from '../src/realtime/events';
import { MemoryCache } from '../src/services/cache';
import type { GitHubApi } from '../src/services/github';
import { runTrackedIndex } from '../src/services/jobs';
import { createTokens } from '../src/services/tokens';
import { FakeAi, fakeGitHub } from './fakes';

const MONGO = (process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/devplatform_test') + '_jobs';

const env = loadEnv({
  NODE_ENV: 'test',
  MONGODB_URI: MONGO,
  JWT_ACCESS_SECRET: 'test-access-secret',
  JWT_REFRESH_SECRET: 'test-refresh-secret',
});
const cache = new MemoryCache();
const ai = new AiGateway(new FakeAi(), cache, env);

/** How the fake GitHub should behave for the next runs. */
let failures = 0;
const flakyGitHub: GitHubApi = {
  ...fakeGitHub,
  getTree: async (...args) => {
    if (failures > 0) {
      failures--;
      throw new Error('socket hang up');
    }
    return fakeGitHub.getTree(...args);
  },
};

const sent: Array<{ userId: string; event: string; payload: any }> = [];
const realtime: Realtime = {
  ...silentRealtime,
  toUser: (userId, event, payload) => sent.push({ userId, event, payload: structuredClone(JSON.parse(JSON.stringify(payload))) }),
};

let queue: IndexQueue;
let server: Server;
let base: string;

before(async () => {
  assert.match(new URL(MONGO).pathname, /test/, 'Refusing to run against a non-test database');
  await mongoose.connect(MONGO, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  const inline = () =>
    createInlineQueue(
      (id, attempt, jobId) =>
        runTrackedIndex(id, attempt, jobId, { env, github: flakyGitHub, ai, realtime }),
      { retryDelayMs: 1 }
    );
  queue = inline();
  server = createServer(
    createApp({
      env, cache, ai, realtime,
      queue: {
        enqueue: (id, jobId) => queue.enqueue(id, jobId),
        close: () => queue.close(),
      },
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
const register = async () => {
  const res = await call('POST', '/auth/register', undefined, {
    name: `Person ${++count}`, email: `jobs${count}@example.com`, password: 'correct-horse',
  });
  return { token: res.data.accessToken as string, id: res.data.user.id as string };
};

const index = async (token: string, repo: string) => {
  const res = await call('POST', '/indexes', token, { url: `acme/${repo}` });
  assert.equal(res.status, 202);
  await queue.close(); // Waits for every queued job.
  return (await call('GET', '/jobs', token)).data.jobs[0];
};

describe('job history', () => {
  it('records attempts, duration, result and a log, and notifies', async () => {
    const person = await register();
    failures = 1;
    const job = await index(person.token, 'one');

    assert.equal(job.status, 'succeeded');
    assert.equal(job.attempts, 2);
    assert.equal(job.maxAttempts, 3);
    assert.ok(job.durationMs >= 0);
    assert.equal(job.result.files, 3);
    assert.equal(job.log, undefined, 'the list leaves logs out');

    const detail = (await call('GET', `/jobs/${job.id}`, person.token)).data;
    const messages = detail.log.map((l: { message: string }) => l.message).join('\n');
    assert.match(messages, /Attempt 1 of 3 started[\s\S]*Trying again[\s\S]*Attempt 2 of 3[\s\S]*Finished: 3 files/);

    const mine = sent.filter((e) => e.userId === person.id);
    assert.ok(mine.some((e) => e.event === 'job:update' && e.payload.status === 'retrying'));
    const notifications = (await call('GET', '/notifications', person.token)).data;
    assert.equal(notifications.unread, 1);
    assert.match(notifications.items[0].title, /acme\/one is ready/);
  });

  it('marks a job failed, then lets it be run again', async () => {
    const person = await register();
    failures = 99;
    const failed = await index(person.token, 'two');
    assert.equal(failed.status, 'failed');
    assert.equal(failed.attempts, 3);
    assert.match(failed.error, /Indexing failed/);
    assert.equal((await call('GET', '/notifications', person.token)).data.items[0].tone, 'bad');

    failures = 0;
    const retry = await call('POST', `/jobs/${failed.id}/retry`, person.token);
    assert.equal(retry.status, 202);
    assert.equal(retry.data.trigger, 'retry');
    await queue.close();

    const list = (await call('GET', '/jobs', person.token)).data;
    assert.equal(list.jobs[0].status, 'succeeded');
    assert.deepEqual([list.stats.total, list.stats.succeeded, list.stats.failed], [2, 1, 1]);
    assert.equal((await call('POST', `/jobs/${list.jobs[0].id}/retry`, person.token)).status, 400);
  });

  it('keeps jobs and notifications private', async () => {
    const [owner, other] = [await register(), await register()];
    const job = await index(owner.token, 'three');
    assert.equal((await call('GET', `/jobs/${job.id}`, other.token)).status, 404);
    assert.equal((await call('POST', `/jobs/${job.id}/retry`, other.token)).status, 404);
    assert.equal((await call('GET', '/notifications', other.token)).data.items.length, 0);

    const [note] = (await call('GET', '/notifications', owner.token)).data.items;
    await call('POST', '/notifications/read', other.token, { id: note.id });
    assert.equal((await call('GET', '/notifications', owner.token)).data.unread, 1);
    await call('POST', '/notifications/read', owner.token, {});
    assert.equal((await call('GET', '/notifications', owner.token)).data.unread, 0);
  });

  it('tells a board owner when someone joins', async () => {
    const [owner, guest] = [await register(), await register()];
    const [board] = (await call('GET', '/boards', owner.token)).data;
    await call('POST', '/boards/join', guest.token, { code: board.invite.code });
    await call('POST', '/boards/join', guest.token, { code: board.invite.code });
    const { items } = (await call('GET', '/notifications', owner.token)).data;
    assert.equal(items.filter((n: { title: string }) => n.title.includes('joined')).length, 1);
  });
});
