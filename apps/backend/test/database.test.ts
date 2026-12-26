/** Indexes, pagination, concurrent writes, data ownership and error shapes. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose, { Model, Types } from 'mongoose';
import { AiGateway } from '../src/ai/usage';
import { createApp } from '../src/app';
import { loadEnv } from '../src/config/env';
import { notFound } from '../src/lib/errors';
import { Analysis } from '../src/models/Analysis';
import { Board } from '../src/models/Board';
import { Chunk } from '../src/models/Chunk';
import { JobRun } from '../src/models/JobRun';
import { Notification } from '../src/models/Notification';
import { RepoIndex } from '../src/models/RepoIndex';
import { Review } from '../src/models/Review';
import { Session } from '../src/models/Session';
import { Task } from '../src/models/Task';
import { User } from '../src/models/User';
import type { IndexQueue } from '../src/queue/indexQueue';
import { RetrieverStore } from '../src/rag/store';
import { silentRealtime } from '../src/realtime/events';
import { MemoryCache } from '../src/services/cache';
import type { GitHubApi } from '../src/services/github';
import { createTokens } from '../src/services/tokens';
import { FakeAi, fakeGitHub } from './fakes';

const MONGO = (process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/devplatform_test') + '_database';
const env = loadEnv({
  NODE_ENV: 'test',
  MONGODB_URI: MONGO,
  JWT_ACCESS_SECRET: 'test-access-secret',
  JWT_REFRESH_SECRET: 'test-refresh-secret',
});

/** GitHub answers are cached for a minute; a test that revokes access must not wait for that. */
class FreshCache extends MemoryCache {
  async get<T>(key: string) {
    return key.startsWith('gh:') ? null : super.get<T>(key);
  }
}

/** Who can currently read the private repository "secret" on GitHub. */
const allowed = new Set<string>();
const hidden: GitHubApi = {
  ...fakeGitHub,
  getRepo: async (owner, repo) => {
    if (repo === 'secret') throw notFound('Not found on GitHub. Is it public?');
    return fakeGitHub.getRepo(owner, repo);
  },
};
const privateAccess: GitHubApi = {
  ...fakeGitHub,
  getRepo: async (owner, repo) => ({ ...(await fakeGitHub.getRepo(owner, repo)), private: repo === 'secret' }),
};

const enqueued: string[] = [];
const queue: IndexQueue = { enqueue: async (id) => void enqueued.push(id), close: async () => {} };

let server: Server;
let base: string;

before(async () => {
  assert.match(new URL(MONGO).pathname, /test/, 'Refusing to run against a non-test database');
  await mongoose.connect(MONGO, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

  const cache = new FreshCache();
  const app = createApp({
    env, cache, queue,
    ai: new AiGateway(new FakeAi(), cache, env),
    tokens: createTokens(env),
    github: hidden,
    githubFor: async (userId) =>
      allowed.has(userId) ? { client: privateAccess, scope: userId } : { client: hidden, scope: 'public' },
    realtime: silentRealtime,
    retrievers: new RetrieverStore(),
  });
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(async () => {
  server?.close();
  if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

interface Person {
  id: string;
  token: string;
}

const call = async (method: string, path: string, person?: Person, body?: unknown, raw?: string) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(person ? { Authorization: `Bearer ${person.token}` } : {}),
    },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const json = response.headers.get('content-type')?.includes('json');
  return { status: response.status, body: (json ? await response.json() : await response.text()) as any };
};

let people = 0;
const signUp = async (): Promise<Person> => {
  const reply = await call('POST', '/auth/register', undefined, {
    name: 'Person',
    email: `person-${++people}@example.com`,
    password: 'a-long-password',
  });
  assert.equal(reply.status, 201);
  return { id: reply.body.data.user.id, token: reply.body.data.accessToken };
};

const review = (userId: string, createdAt: Date, title: string) => ({
  userId, title, createdAt, verdict: 'comment', summary: 's', findings: [], files: [], stats: {},
});

const job = (userId: string, status: string, durationMs?: number) => ({
  userId, indexId: new Types.ObjectId(), repository: 'a/b', maxAttempts: 3, status, durationMs,
});

describe('constraints and indexes', () => {
  it('rejects duplicates and invalid documents', async () => {
    const userId = new Types.ObjectId();
    await RepoIndex.create({ userId, owner: 'a', repo: 'b' });
    await assert.rejects(RepoIndex.create({ userId, owner: 'a', repo: 'b' }), { code: 11000 });
    await User.create({ name: 'Ada', email: 'dup@example.com', password: 'a-long-password' });
    await assert.rejects(
      User.create({ name: 'Ada', email: 'DUP@example.com', password: 'a-long-password' }),
      { code: 11000 }
    );
    await assert.rejects(Board.create({ ownerId: userId, inviteCode: 'x1' }), /name/);
    await assert.rejects(Task.create({ boardId: userId, title: 't', order: 0, createdBy: userId, status: 'nope' as never }), /status/);
  });

  it('answers the frequent queries from an index, without sorting in memory', async () => {
    const id = new Types.ObjectId();
    const newest = { createdAt: -1, _id: -1 } as const;
    const older = { createdAt: { $lte: new Date() }, $or: [{ createdAt: { $lt: new Date() } }, { _id: { $lt: id } }] };
    const queries: Array<[string, Model<any>, object, Record<string, 1 | -1>?]> = [
      ['boards of an owner', Board, { ownerId: id }],
      ['boards of a member', Board, { memberIds: id }],
      ['a board column', Task, { boardId: id, status: 'todo' }, { order: -1 }],
      ['chunks of an index', Chunk, { indexId: id }],
      ['analyses of an index', Analysis, { indexId: id }],
      ['jobs of an index', JobRun, { indexId: id }],
      ['sessions of a user', Session, { userId: id }],
      ['a page of analyses', Analysis, { userId: id, ...older }, newest],
      ['a page of reviews', Review, { userId: id, ...older }, newest],
      ['a page of jobs', JobRun, { userId: id, ...older }, newest],
      ['a page of notifications', Notification, { userId: id, ...older }, newest],
    ];

    const problems: string[] = [];
    for (const [name, model, filter, sort] of queries) {
      const explained: any = await model.find(filter).sort(sort ?? {}).explain('queryPlanner');
      const plan = JSON.stringify(explained.queryPlanner.winningPlan);
      if (plan.includes('"COLLSCAN"')) problems.push(`${name}: scans the collection`);
      if (plan.includes('"SORT"')) problems.push(`${name}: sorts in memory`);
    }
    assert.deepEqual(problems, []);
  });
});

describe('pagination', () => {
  it('walks every record once, newest first, even when times are equal', async () => {
    const [me, other] = [await signUp(), await signUp()];
    const start = Date.now() - 60_000;
    // Groups of five share a timestamp, so a page boundary falls inside a group.
    await Review.insertMany(Array.from({ length: 27 }, (_, i) => review(me.id, new Date(start + Math.floor(i / 5) * 1000), `r${i}`)));
    await Review.insertMany([review(other.id, new Date(), 'theirs')]);

    const seen: string[] = [];
    const times: number[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const reply: any = await call('GET', `/reviews?limit=8${cursor ? `&cursor=${cursor}` : ''}`, me);
      assert.equal(reply.status, 200);
      seen.push(...reply.body.data.map((r: any) => r.title));
      times.push(...reply.body.data.map((r: any) => Date.parse(r.createdAt)));
      cursor = reply.body.meta.nextCursor;
      pages++;
    } while (cursor && pages < 10);

    assert.equal(pages, 4);
    assert.equal(new Set(seen).size, 27);
    assert.ok(!seen.includes('theirs'));
    assert.deepEqual(times, [...times].sort((a, b) => b - a));
  });

  it('keeps the old page size by default and rejects bad paging input', async () => {
    const me = await signUp();
    await Review.insertMany(Array.from({ length: 22 }, (_, i) => review(me.id, new Date(Date.now() - i * 1000), `r${i}`)));
    const first = await call('GET', '/reviews', me);
    assert.equal(first.body.data.length, 20);
    assert.ok(first.body.meta.nextCursor);
    for (const bad of ['limit=0', 'limit=101', 'limit=abc', 'cursor=not-a-cursor']) {
      const reply = await call('GET', `/reviews?${bad}`, me);
      assert.deepEqual([reply.status, reply.body.code], [400, 'bad_request'], bad);
    }
  });

  it('cannot be used to read someone else’s records', async () => {
    const [me, other] = [await signUp(), await signUp()];
    await Analysis.insertMany([1, 2].map((n) => ({
      userId: other.id, indexId: new Types.ObjectId(), repository: 'a/b', kind: 'readme', title: `secret ${n}`,
    })));
    const theirs = await call('GET', '/analyses?limit=1', other);
    const reply = await call('GET', `/analyses?cursor=${theirs.body.meta.nextCursor}`, me);
    assert.deepEqual(reply.body.data, []);
  });

  it('counts every job in the totals and filters by status', async () => {
    const me = await signUp();
    await JobRun.insertMany([
      ...Array.from({ length: 55 }, () => job(me.id, 'succeeded', 1000)),
      job(me.id, 'failed'),
      job(me.id, 'failed'),
      job(me.id, 'running'),
    ]);
    const all = await call('GET', '/jobs', me);
    assert.equal(all.body.data.jobs.length, 50);
    assert.deepEqual(
      [all.body.data.stats.total, all.body.data.stats.succeeded, all.body.data.stats.failed, all.body.data.stats.active],
      [58, 55, 2, 1]
    );
    const rest = await call('GET', `/jobs?cursor=${all.body.meta.nextCursor}`, me);
    assert.equal(rest.body.data.jobs.length, 8);
    assert.equal(rest.body.meta.nextCursor, null);

    const failed = await call('GET', '/jobs?status=failed', me);
    assert.deepEqual(failed.body.data.jobs.map((j: any) => j.status), ['failed', 'failed']);
    assert.equal(failed.body.data.stats.total, 58); // Totals describe everything, not the filter.
    assert.equal((await call('GET', '/jobs?status=nope', me)).status, 400);
  });
});

describe('run again', () => {
  it('is marked only on the newest run of a repository, even when filtered', async () => {
    const me = await signUp();
    const indexId = new Types.ObjectId();
    const run = (status: string, agoMs: number) => ({
      ...job(me.id, status),
      indexId,
      createdAt: new Date(Date.now() - agoMs),
    });
    await JobRun.insertMany([run('failed', 2000), run('succeeded', 1000)]);
    const failed = await call('GET', '/jobs?status=failed', me);
    assert.deepEqual(failed.body.data.jobs.map((j: any) => j.latest), [false]);
    const all = await call('GET', '/jobs', me);
    assert.deepEqual(all.body.data.jobs.map((j: any) => j.latest), [true, false]);
  });
});

describe('requests that arrive together', () => {
  const index = (person: Person) => call('POST', '/indexes', person, { url: 'acme/sample' });

  it('starts one job for a new repository, however many ask', async () => {
    const me = await signUp();
    enqueued.length = 0;
    const replies = await Promise.all([index(me), index(me), index(me), index(me)]);
    assert.deepEqual(replies.map((r) => r.status), [202, 202, 202, 202]);
    assert.equal(await RepoIndex.countDocuments({ userId: me.id }), 1);
    assert.equal(enqueued.length, 1);
  });

  it('starts one job when a finished index is refreshed', async () => {
    const me = await signUp();
    await index(me);
    await RepoIndex.updateMany({ userId: me.id }, { status: 'ready' });
    enqueued.length = 0;
    await Promise.all([index(me), index(me), index(me), index(me)]);
    assert.equal(enqueued.length, 1);
  });

  it('runs a failed job again only once', async () => {
    const me = await signUp();
    await index(me);
    await RepoIndex.updateMany({ userId: me.id }, { status: 'failed' });
    await JobRun.updateMany({ userId: me.id }, { status: 'failed' });
    const failed = await JobRun.findOne({ userId: me.id });
    enqueued.length = 0;
    const retry = () => call('POST', `/jobs/${failed!.id}/retry`, me);
    const replies = await Promise.all([retry(), retry(), retry()]);
    assert.deepEqual(replies.map((r) => r.status).sort(), [202, 409, 409]);
    assert.equal(enqueued.length, 1);
  });
});

describe('private repositories', () => {
  const ready = async (person: Person, url: string) => {
    const reply = await call('POST', '/indexes', person, { url });
    assert.equal(reply.status, 202);
    await RepoIndex.updateOne({ _id: reply.body.data.id }, { status: 'ready', mode: 'keyword', commitSha: 'abc123' });
    return reply.body.data.id as string;
  };

  const uses = (person: Person, id: string) =>
    Promise.all([
      call('POST', `/indexes/${id}/ask`, person, { question: 'where is auth?' }),
      call('POST', `/analyses/documents/${id}`, person, { kind: 'readme' }),
      call('POST', `/analyses/issues/${id}`, person, { text: 'sessions are not refreshed here' }),
      call('POST', '/planner', person, { goal: 'add a refresh endpoint', indexId: id }),
    ]);

  it('stop answering once access on GitHub is gone, but can still be removed', async () => {
    const me = await signUp();
    allowed.add(me.id);
    const id = await ready(me, 'acme/secret');
    assert.equal((await call('POST', `/indexes/${id}/ask`, me, { question: 'where is auth?' })).status, 200);

    allowed.delete(me.id);
    assert.deepEqual((await uses(me, id)).map((r) => r.status), [404, 404, 404, 404]);
    assert.equal((await call('DELETE', `/indexes/${id}`, me)).status, 200);
  });

  it('leave public repositories alone', async () => {
    const me = await signUp();
    const id = await ready(me, 'acme/sample');
    assert.equal((await call('POST', `/indexes/${id}/ask`, me, { question: 'where is auth?' })).status, 200);
  });
});

describe('error replies', () => {
  it('always carry a code', async () => {
    const me = await signUp();
    const route = await call('GET', '/nothing-here', me);
    assert.deepEqual([route.status, route.body.code], [404, 'not_found']);
    const json = await call('POST', '/indexes', me, undefined, '{"url":');
    assert.deepEqual([json.status, json.body.code], [400, 'invalid_body']);
    const large = await call('POST', '/indexes', me, { url: 'x'.repeat(400_000) });
    assert.deepEqual([large.status, large.body.code], [413, 'payload_too_large']);
  });

  it('does not treat an empty notification id as "all of them"', async () => {
    const me = await signUp();
    await Notification.create({ userId: me.id, title: 'One' });
    assert.ok([400, 404].includes((await call('POST', '/notifications/read', me, { id: '' })).status));
    assert.equal(await Notification.countDocuments({ userId: me.id, readAt: null }), 1);
  });
});
