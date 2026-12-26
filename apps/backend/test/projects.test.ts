/** Projects: details, linked repositories, their history, and who may do what. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ActivityEvent } from '../src/models/ActivityEvent';
import { Repository } from '../src/models/Repository';
import { startApp, TestApp } from './harness';

let app: TestApp;
before(async () => {
  app = await startApp('projects');
});
after(() => app?.close());

describe('projects', () => {
  let owner: { token: string; id: string };
  let viewer: { token: string; id: string };
  let stranger: { token: string; id: string };
  let project: string;

  before(async () => {
    [owner, viewer, stranger] = [
      await app.register('Olive'),
      await app.register('Victor'),
      await app.register('Sam'),
    ];
  });

  it('creates a project with a description and lists it with task counts', async () => {
    const created = await app.call('POST', '/boards', owner.token, { name: 'Billing', description: 'Invoices' });
    assert.equal(created.status, 201);
    project = created.data.id;
    assert.equal(created.data.description, 'Invoices');
    assert.deepEqual(created.data.repositories, []);

    await app.call('POST', `/boards/${project}/tasks`, owner.token, { title: 'One' });
    await app.call('POST', `/boards/${project}/tasks`, owner.token, { title: 'Two', status: 'done' });
    const list = await app.call('GET', '/boards', owner.token);
    assert.deepEqual(list.data.find((b: any) => b.id === project).tasks, { total: 2, done: 1 });
  });

  it('lets only the owner edit the name or description', async () => {
    const invite = await app.call('POST', `/boards/${project}/invite`, owner.token, { role: 'viewer' });
    await app.call('POST', '/boards/join', viewer.token, { code: invite.data.invite.code });

    assert.equal((await app.call('PATCH', `/boards/${project}`, viewer.token, { name: 'Mine' })).status, 403);
    assert.equal((await app.call('PATCH', `/boards/${project}`, stranger.token, { name: 'Mine' })).status, 404);
    assert.equal((await app.call('PATCH', `/boards/${project}`, owner.token, {})).status, 400);

    const edited = await app.call('PATCH', `/boards/${project}`, owner.token, { description: 'Invoices and tax' });
    assert.equal(edited.data.name, 'Billing', 'the name is kept');
    assert.equal(edited.data.description, 'Invoices and tax');
  });

  it('links a connected public repository, but not a private or borrowed one', async () => {
    const mine = await app.call('POST', '/repositories', owner.token, { url: 'acme/sample' });
    const secret = await app.call('POST', '/repositories', owner.token, { url: 'acme/hidden' });
    await Repository.updateOne({ _id: secret.data.id }, { isPrivate: true });
    const link = (token: string, repositoryId: string) =>
      app.call('POST', `/boards/${project}/repositories`, token, { repositoryId });

    assert.equal((await link(owner.token, secret.data.id)).status, 400);
    assert.equal((await link(viewer.token, mine.data.id)).status, 403, 'viewers cannot link');
    assert.equal((await link(stranger.token, mine.data.id)).status, 404);

    const linked = await link(owner.token, mine.data.id);
    assert.deepEqual(linked.data.repositories, [{ owner: 'acme', repo: 'sample' }]);
    assert.equal((await link(owner.token, mine.data.id)).data.repositories.length, 1, 'linked once');

    const other = await app.call('POST', '/repositories', viewer.token, { url: 'acme/other' });
    assert.equal((await link(owner.token, other.data.id)).status, 404, 'someone else’s connection');

    const unlinked = await app.call('DELETE', `/boards/${project}/repositories/acme/sample`, owner.token);
    assert.deepEqual(unlinked.data.repositories, []);
  });

  it('shows the project’s history to members only', async () => {
    const tasks = (await app.call('GET', `/boards/${project}`, owner.token)).data.tasks;
    await app.call('PATCH', `/tasks/${tasks[0]._id}`, owner.token, { status: 'review' });

    const feed = await app.call('GET', `/activity?boardId=${project}`, viewer.token);
    const titles = feed.data.map((item: any) => item.title);
    for (const expected of [
      'Olive created the project “Billing”',
      'Olive edited the project “Billing”',
      'Olive linked acme/sample',
      'You joined',
      'Olive moved “One” to Review',
    ]) {
      assert.ok(titles.includes(expected), `missing: ${expected} in ${titles.join(' | ')}`);
    }
    assert.ok(!titles.some((t: string) => t.startsWith('Connected')), 'personal items are left out');
    assert.equal((await app.call('GET', `/activity?boardId=${project}`, stranger.token)).status, 404);
    const own = await app.call('GET', '/activity', stranger.token);
    assert.equal(own.data.length, 0);
  });

  it('removes the history with the project', async () => {
    assert.equal((await app.call('DELETE', `/boards/${project}`, owner.token)).status, 200);
    assert.equal(await ActivityEvent.countDocuments({ boardId: project }), 0);
  });
});
