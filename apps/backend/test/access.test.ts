/** Board roles and invites, account management and the data migration. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose, { Types } from 'mongoose';
import { AiGateway } from '../src/ai/usage';
import { createApp } from '../src/app';
import { loadEnv } from '../src/config/env';
import { legacyTasks } from '../src/migrations/001-legacy-tasks';
import { runMigrations } from '../src/migrations/runner';
import { Board } from '../src/models/Board';
import { Chunk } from '../src/models/Chunk';
import { RepoIndex } from '../src/models/RepoIndex';
import { Review } from '../src/models/Review';
import { Session } from '../src/models/Session';
import { Task } from '../src/models/Task';
import { User } from '../src/models/User';
import { createInlineQueue } from '../src/queue/indexQueue';
import { RetrieverStore } from '../src/rag/store';
import { silentRealtime } from '../src/realtime/events';
import { MemoryCache } from '../src/services/cache';
import { createTokens } from '../src/services/tokens';
import { FakeAi, fakeGitHub } from './fakes';

const MONGO = (process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/devplatform_test') + '_access';

const env = loadEnv({
  NODE_ENV: 'test',
  MONGODB_URI: MONGO,
  JWT_ACCESS_SECRET: 'test-access-secret',
  JWT_REFRESH_SECRET: 'test-refresh-secret',
});
const cache = new MemoryCache();
let server: Server;
let base: string;

before(async () => {
  assert.match(new URL(MONGO).pathname, /test/, 'Refusing to run against a non-test database');
  await mongoose.connect(MONGO, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

  server = createServer(
    createApp({
      env,
      cache,
      ai: new AiGateway(new FakeAi(), cache, env),
      tokens: createTokens(env),
      github: fakeGitHub,
      realtime: silentRealtime,
      queue: createInlineQueue(async () => {}),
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

interface Person {
  id: string;
  email: string;
  token: string;
  cookie: string;
}

const call = async (
  method: string,
  path: string,
  person?: Person | null,
  body?: unknown,
  cookie?: string
) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(person ? { Authorization: `Bearer ${person.token}` } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = response.status === 204 ? null : ((await response.json()) as { data?: any });
  return {
    status: response.status,
    data: json?.data,
    cookie: response.headers.getSetCookie()[0]?.split(';')[0],
  };
};

const PASSWORD = 'correct-horse';
let count = 0;

const register = async (): Promise<Person> => {
  const email = `access${++count}@example.com`;
  const res = await call('POST', '/auth/register', null, { name: `Person ${count}`, email, password: PASSWORD });
  assert.equal(res.status, 201);
  return { id: res.data.user.id, email, token: res.data.accessToken, cookie: res.cookie! };
};

const myBoard = async (person: Person) => (await call('GET', '/boards', person)).data[0];
const addTask = async (person: Person, boardId: string, title = 'A task') =>
  call('POST', `/boards/${boardId}/tasks`, person, { title });

/** Owner with a board, plus one member who joined with the given role. */
const shared = async (role: 'editor' | 'viewer') => {
  const [owner, guest] = [await register(), await register()];
  const board = await myBoard(owner);
  const invited = await call('POST', `/boards/${board.id}/invite`, owner, { role });
  const joined = await call('POST', '/boards/join', guest, { code: invited.data.invite.code });
  assert.equal(joined.status, 200);
  return { owner, guest, board, joined: joined.data };
};

describe('board roles', () => {
  it('lets a viewer read but not change anything', async () => {
    const { owner, guest, board, joined } = await shared('viewer');
    assert.equal(joined.role, 'viewer');
    assert.equal(joined.invite, null, 'the invite code is for the owner only');

    const task = (await addTask(owner, board.id)).data;
    assert.equal((await call('GET', `/boards/${board.id}`, guest)).status, 200);

    const attempts = [
      addTask(guest, board.id),
      call('POST', `/boards/${board.id}/tasks/bulk`, guest, { tasks: [{ title: 'x' }] }),
      call('PATCH', `/tasks/${task._id}`, guest, { title: 'changed' }),
      call('DELETE', `/tasks/${task._id}`, guest),
    ];
    for (const attempt of await Promise.all(attempts)) assert.equal(attempt.status, 403);
  });

  it('lets an editor change tasks but not manage the board', async () => {
    const { owner, guest, board } = await shared('editor');
    assert.equal((await addTask(guest, board.id)).status, 201);

    const forbidden = [
      call('PATCH', `/boards/${board.id}`, guest, { name: 'Mine now' }),
      call('DELETE', `/boards/${board.id}`, guest),
      call('POST', `/boards/${board.id}/invite`, guest, {}),
      call('PATCH', `/boards/${board.id}/members/${owner.id}`, guest, { role: 'viewer' }),
      call('DELETE', `/boards/${board.id}/members/${owner.id}`, guest),
    ];
    for (const attempt of await Promise.all(forbidden)) assert.equal(attempt.status, 403);
  });

  it('applies a role change immediately, and removal hides the board', async () => {
    const { owner, guest, board } = await shared('editor');
    await call('PATCH', `/boards/${board.id}/members/${guest.id}`, owner, { role: 'viewer' });
    assert.equal((await addTask(guest, board.id)).status, 403);

    await call('DELETE', `/boards/${board.id}/members/${guest.id}`, owner);
    assert.equal((await call('GET', `/boards/${board.id}`, guest)).status, 404);
  });

  it('lets a member leave, but not the owner', async () => {
    const { owner, guest, board } = await shared('viewer');
    assert.equal((await call('DELETE', `/boards/${board.id}/members/${guest.id}`, guest)).status, 200);
    assert.equal((await call('DELETE', `/boards/${board.id}/members/${owner.id}`, owner)).status, 400);
  });

  it('stops expired, replaced and revoked invite codes from working', async () => {
    const [owner, guest] = [await register(), await register()];
    const board = await myBoard(owner);
    const join = (code: string) => call('POST', '/boards/join', guest, { code });

    const first = (await call('POST', `/boards/${board.id}/invite`, owner, {})).data.invite.code;
    const second = (await call('POST', `/boards/${board.id}/invite`, owner, {})).data.invite.code;
    assert.equal((await join(first)).status, 404, 'replaced');

    await Board.updateOne({ _id: board.id }, { inviteExpiresAt: new Date(Date.now() - 1000) });
    assert.equal((await join(second)).status, 404, 'expired');

    const third = (await call('POST', `/boards/${board.id}/invite`, owner, {})).data.invite.code;
    const revoked = await call('DELETE', `/boards/${board.id}/invite`, owner);
    assert.equal(revoked.data.invite, null);
    assert.equal((await join(third)).status, 404, 'revoked');
  });

  it('keeps the existing role when an invite is opened again', async () => {
    const { owner, guest, board } = await shared('viewer');
    const editorInvite = (await call('POST', `/boards/${board.id}/invite`, owner, { role: 'editor' })).data;
    const again = await call('POST', '/boards/join', guest, { code: editorInvite.invite.code });
    assert.equal(again.data.role, 'viewer');
  });

  it('deletes a board together with its tasks', async () => {
    const owner = await register();
    const board = await myBoard(owner);
    await addTask(owner, board.id);
    assert.equal((await call('DELETE', `/boards/${board.id}`, owner)).status, 200);
    assert.equal(await Task.countDocuments({ boardId: board.id }), 0);
  });
});

describe('account', () => {
  it('changes the password and ends other sessions', async () => {
    const person = await register();
    const elsewhere = await call('POST', '/auth/login', null, { email: person.email, password: PASSWORD });

    const wrong = await call('POST', '/account/password', person, {
      currentPassword: 'not-it',
      newPassword: 'another-good-one',
    });
    assert.equal(wrong.status, 400);

    const changed = await call('POST', '/account/password', person, {
      currentPassword: PASSWORD,
      newPassword: 'another-good-one',
    });
    assert.equal(changed.status, 200);
    assert.equal((await call('POST', '/auth/refresh', null, undefined, elsewhere.cookie)).status, 401);
    assert.equal((await call('POST', '/auth/refresh', null, undefined, person.cookie)).status, 200);
    const login = await call('POST', '/auth/login', null, { email: person.email, password: 'another-good-one' });
    assert.equal(login.status, 200);
  });

  it('asks for the password before deleting', async () => {
    const person = await register();
    assert.equal((await call('DELETE', '/account', person, {})).status, 400);
    assert.ok(await User.exists({ _id: person.id }));
  });

  it('removes a person’s data and hands shared boards to another member', async () => {
    const { owner, guest, board } = await shared('editor');
    const solo = (await call('POST', '/boards', owner, { name: 'Private plans' })).data;
    await addTask(owner, solo.id);
    const sharedTask = (await addTask(owner, board.id, 'Stays')).data;
    await call('PATCH', `/tasks/${sharedTask._id}`, owner, { assigneeId: owner.id });

    const index = await RepoIndex.create({ userId: owner.id, owner: 'a', repo: 'b' });
    await Chunk.create({ indexId: index._id, path: 'x', language: 'ts', startLine: 1, endLine: 1, content: 'x', hash: 'h' });
    await Review.create({
      userId: owner.id, title: 't', verdict: 'approve', summary: 's', findings: [], files: [], stats: {},
    });

    const res = await call('DELETE', '/account', owner, { password: PASSWORD });
    assert.equal(res.status, 200);
    assert.deepEqual(res.data, { boardsDeleted: 1, boardsTransferred: 1 });

    for (const [name, total] of [
      ['user', await User.countDocuments({ _id: owner.id })],
      ['sessions', await Session.countDocuments({ userId: owner.id })],
      ['indexes', await RepoIndex.countDocuments({ userId: owner.id })],
      ['chunks', await Chunk.countDocuments({ indexId: index._id })],
      ['reviews', await Review.countDocuments({ userId: owner.id })],
      ['solo board tasks', await Task.countDocuments({ boardId: solo.id })],
    ] as const) {
      assert.equal(total, 0, name);
    }

    const after = await call('GET', `/boards/${board.id}`, guest);
    assert.equal(after.data.board.role, 'owner');
    assert.equal(after.data.tasks.length, 1);
    assert.equal(after.data.tasks[0].assigneeId, null);
    assert.equal((await call('POST', '/auth/refresh', null, undefined, owner.cookie)).status, 401);
  });
});

describe('migration of tasks from the first version', () => {
  const legacy = (createdBy: string) => ({
    title: 'Old task',
    status: 'done',
    priority: 'low',
    assignee: null,
    boardId: 'default-board',
    order: 0,
    createdBy,
    createdAt: new Date('2026-06-01'),
    updatedAt: new Date('2026-06-02'),
  });

  it('only reports in a dry run, moves tasks when applied, and runs once', async () => {
    const person = await register();
    await Task.collection.insertMany([legacy(person.id), legacy(new Types.ObjectId().toString())]);
    const stringIds = () => Task.collection.countDocuments({ boardId: { $type: 'string' } });
    const migrations = () => mongoose.connection.collection('migrations').countDocuments();

    const [dry] = await runMigrations([legacyTasks], false);
    assert.deepEqual([dry.found, dry.changed, dry.skipped], [2, 1, 1]);
    assert.equal(await stringIds(), 2);
    assert.equal(await migrations(), 0);

    await runMigrations([legacyTasks], true);
    assert.equal(await stringIds(), 1, 'the task with no creator is left alone');

    const board = await myBoard(person);
    const [moved] = (await call('GET', `/boards/${board.id}`, person)).data.tasks;
    assert.equal(moved.title, 'Old task');
    assert.ok(moved.completedAt);

    assert.deepEqual(await runMigrations([legacyTasks], true), []);
  });
});
