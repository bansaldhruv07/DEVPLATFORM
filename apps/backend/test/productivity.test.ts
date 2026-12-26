/** Due dates, assigned work, notification preferences, search and leaving mid-request. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { Types } from 'mongoose';
import { notFound } from '../src/lib/errors';
import { Analysis } from '../src/models/Analysis';
import { Notification } from '../src/models/Notification';
import { RepoIndex } from '../src/models/RepoIndex';
import { fakeGitHub } from './fakes';
import { startApp, TestApp } from './harness';

let app: TestApp;
let owner: { token: string; id: string };
let mate: { token: string; id: string };
let stranger: { token: string; id: string };
let board: string;

before(async () => {
  app = await startApp('productivity', {
    // Stands in for a private repository whose access has been taken away.
    github: {
      ...fakeGitHub,
      getRepo: async (o, r) => {
        if (r === 'revoked') throw notFound('Not found on GitHub. Is it public?');
        return fakeGitHub.getRepo(o, r);
      },
    },
  });
  [owner, mate, stranger] = [await app.register('Olive'), await app.register('Mona'), await app.register('Sam')];
  board = (await app.call('POST', '/boards', owner.token, { name: 'Payments', description: 'Card handling' })).data.id;
  const invite = await app.call('POST', `/boards/${board}/invite`, owner.token, { role: 'editor' });
  await app.call('POST', '/boards/join', mate.token, { code: invite.data.invite.code });
});
after(() => app?.close());

const addTask = async (body: object) =>
  (await app.call('POST', `/boards/${board}/tasks`, owner.token, body)).data;
const assignments = () =>
  Notification.find({ userId: mate.id, title: /assigned you/ }).sort({ createdAt: 1, _id: 1 });

describe('due dates and assigned work', () => {
  it('keeps a due date, rejects a bad one and lets it be cleared', async () => {
    const task = await addTask({ title: 'Refunds', dueDate: '2026-03-31' });
    assert.equal(task.dueDate, '2026-03-31');

    for (const dueDate of ['2026-02-30', 'tomorrow', '2026-03-31T10:00:00Z']) {
      const bad = await app.call('PATCH', `/tasks/${task._id}`, owner.token, { dueDate });
      assert.equal(bad.status, 400, dueDate);
    }
    const cleared = await app.call('PATCH', `/tasks/${task._id}`, owner.token, { dueDate: null });
    assert.equal(cleared.data.dueDate, null);
  });

  it('lists your unfinished tasks, soonest first and undated last', async () => {
    for (const [title, dueDate, status] of [
      ['Later', '2026-09-01', 'todo'],
      ['Undated', null, 'todo'],
      ['Sooner', '2026-04-01', 'review'],
      ['Finished', '2026-01-01', 'done'],
    ] as const) {
      const task = await addTask({ title, status, ...(dueDate ? { dueDate } : {}) });
      await app.call('PATCH', `/tasks/${task._id}`, owner.token, { assigneeId: mate.id });
    }

    const mine = await app.call('GET', '/tasks/mine', mate.token);
    assert.deepEqual(mine.data.map((t: any) => t.title), ['Sooner', 'Later', 'Undated']);
    assert.equal(mine.data[0].boardName, 'Payments');
    assert.deepEqual((await app.call('GET', '/tasks/mine', owner.token)).data, []);
  });

  it('tells someone once when a task becomes theirs, and never about their own choice', async () => {
    const before = (await assignments()).length;
    const task = await addTask({ title: 'Chargebacks' });

    await app.call('PATCH', `/tasks/${task._id}`, mate.token, { assigneeId: mate.id });
    assert.equal((await assignments()).length, before, 'taking a task yourself is not news');

    await app.call('PATCH', `/tasks/${task._id}`, owner.token, { assigneeId: null });
    await app.call('PATCH', `/tasks/${task._id}`, owner.token, { assigneeId: mate.id });
    await app.call('PATCH', `/tasks/${task._id}`, owner.token, { assigneeId: mate.id, priority: 'high' });
    const sent = await assignments();
    assert.equal(sent.length, before + 1);
    assert.equal(sent.at(-1)!.link, `/dashboard/kanban?board=${board}&task=${task._id}`);
  });

  it('sends nothing of a kind the person has turned off', async () => {
    const bad = await app.call('PUT', '/account/notifications', mate.token, { muted: ['everything'] });
    assert.equal(bad.status, 400);
    const saved = await app.call('PUT', '/account/notifications', mate.token, { muted: ['tasks', 'tasks'] });
    assert.deepEqual(saved.data.mutedNotifications, ['tasks']);

    const before = (await assignments()).length;
    const task = await addTask({ title: 'Disputes' });
    await app.call('PATCH', `/tasks/${task._id}`, owner.token, { assigneeId: mate.id });
    assert.equal((await assignments()).length, before);

    await app.call('PUT', '/account/notifications', mate.token, { muted: [] });
    assert.deepEqual((await app.call('GET', '/account', mate.token)).data.mutedNotifications, []);
  });
});

describe('search', () => {
  const titles = (res: { data: any }, type: string) =>
    res.data.groups.find((g: any) => g.type === type)?.items.map((i: any) => i.title) ?? [];

  before(async () => {
    await app.call('POST', '/repositories', owner.token, { url: 'acme/payments-api' });
  });

  it('finds projects, tasks and repositories by name, ignoring case', async () => {
    const res = await app.call('GET', '/search?q=PAYMENTS', owner.token);
    assert.equal(res.status, 200);
    assert.deepEqual(titles(res, 'projects'), ['Payments']);
    assert.deepEqual(titles(res, 'repositories'), ['acme/payments-api']);
    const full = await app.call('GET', '/search?q=acme%2Fpayments', owner.token);
    assert.deepEqual(titles(full, 'repositories'), ['acme/payments-api']);
    const tasks = await app.call('GET', '/search?q=refund', mate.token);
    assert.deepEqual(titles(tasks, 'tasks'), ['Refunds']);
  });

  it('shows only what the caller can reach', async () => {
    const res = await app.call('GET', '/search?q=payments', stranger.token);
    assert.deepEqual(res.data.groups, []);
    // A member sees the shared project but not the owner's connected repository.
    const shared = await app.call('GET', '/search?q=payments', mate.token);
    assert.deepEqual(titles(shared, 'projects'), ['Payments']);
    assert.deepEqual(titles(shared, 'repositories'), []);
  });

  it('treats the text literally and refuses one character', async () => {
    assert.deepEqual((await app.call('GET', '/search?q=.*', owner.token)).data.groups, []);
    assert.equal((await app.call('GET', '/search?q=p', owner.token)).status, 400);
    assert.equal((await app.call('GET', '/search?q=pay&type=users', owner.token)).status, 400);
    assert.equal((await app.call('GET', '/search?q=pay', undefined)).status, 401);
  });

  it('pages through one kind without repeating', async () => {
    for (let i = 1; i <= 7; i++) await addTask({ title: `Ledger ${i}` });

    const preview = await app.call('GET', '/search?q=ledger', owner.token);
    const group = preview.data.groups.find((g: any) => g.type === 'tasks');
    assert.equal(group.items.length, 5);
    assert.equal(group.more, true);

    const first = await app.call('GET', '/search?q=ledger&type=tasks&limit=4', owner.token);
    const second = await app.call('GET', `/search?q=ledger&type=tasks&limit=4&cursor=${first.meta.nextCursor}`, owner.token);
    const all = [...titles(first, 'tasks'), ...titles(second, 'tasks')];
    assert.equal(new Set(all).size, 7);
    assert.equal(second.meta.nextCursor, null);
  });
});

describe('saved analyses of a private repository', () => {
  it('cannot be read once access to the repository is lost', async () => {
    const make = async (repo: string) => {
      const index = await RepoIndex.create({ userId: owner.id, owner: 'acme', repo, isPrivate: true });
      const analysis = await Analysis.create({
        userId: owner.id, indexId: index._id, repository: `acme/${repo}`, kind: 'readme', title: 'README', content: 'secret',
      });
      return analysis.id as string;
    };

    assert.equal((await app.call('GET', `/analyses/${await make('kept')}`, owner.token)).status, 200);
    const lost = await app.call('GET', `/analyses/${await make('revoked')}`, owner.token);
    assert.equal(lost.status, 404);
    assert.ok(!JSON.stringify(lost).includes('secret'));

    const orphan = await Analysis.create({
      userId: owner.id, indexId: new Types.ObjectId(), repository: 'acme/x', kind: 'readme', title: 'README',
    });
    assert.equal((await app.call('GET', `/analyses/${orphan.id}`, owner.token)).status, 404);
  });
});

describe('leaving before a review is finished', () => {
  const diff = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1,2 @@\n const a = 1;\n+eval(input);\n';
  const ready = () => Notification.find({ userId: owner.id, title: 'Your review is ready' });

  it('announces it to someone who has gone, and not to someone still waiting', async () => {
    app.model.nextJson = { summary: 'One problem.', findings: [] };
    assert.equal((await app.call('POST', '/reviews', owner.token, { diff })).status, 201);
    assert.equal((await ready()).length, 0);

    // Hold the model until the browser has given up.
    const answer = app.model.generateJson.bind(app.model);
    let asked!: () => void;
    let release!: () => void;
    const started = new Promise<void>((resolve) => (asked = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    app.model.generateJson = async (request) => {
      asked();
      await gate;
      return answer(request);
    };

    const leaving = new AbortController();
    const request = fetch(`${app.base}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${owner.token}` },
      body: JSON.stringify({ diff }),
      signal: leaving.signal,
    });
    await started;
    leaving.abort();
    await assert.rejects(request);
    await sleep(100); // For the server to see the connection close.
    release();

    let found = await ready();
    for (let i = 0; i < 50 && found.length === 0; i++) {
      await sleep(50);
      found = await ready();
    }
    assert.equal(found.length, 1);
    assert.match(found[0].link!, /^\/dashboard\/review\?open=[a-f0-9]{24}$/);
    app.model.generateJson = answer;
  });
});
