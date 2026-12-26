/**
 * Pull requests, commit details, an account's repositories, and GitHub webhooks.
 * GitHub is faked: these check our handling, not GitHub itself.
 */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { Board } from '../src/models/Board';
import { Notification } from '../src/models/Notification';
import { RepoIndex } from '../src/models/RepoIndex';
import { Repository } from '../src/models/Repository';
import { notFound } from '../src/lib/errors';
import { fakeGitHub } from './fakes';
import { startApp, TestApp } from './harness';

const SECRET = 'a-webhook-secret-for-tests';
const connected = new Set<string>();
/** People whose GitHub access to private repositories was taken away. */
const revoked = new Set<string>();

let app: TestApp;
let person: { token: string; id: string };
let repositoryId: string;

before(async () => {
  app = await startApp(
    'webhooks',
    {
      githubFor: async (userId) =>
        connected.has(userId)
          ? {
              client: {
                ...fakeGitHub,
                getRepo: async (owner, repo) => {
                  if (revoked.has(userId)) throw notFound('Not found on GitHub. Is it public?');
                  return fakeGitHub.getRepo(owner, repo);
                },
              },
              scope: userId,
            }
          : { client: fakeGitHub, scope: 'public' },
    },
    { GITHUB_WEBHOOK_SECRET: SECRET }
  );
  person = await app.register('Wendy');
  repositoryId = (await app.call('POST', '/repositories', person.token, { url: 'acme/sample' })).data.id;
});
after(() => app?.close());

let deliveries = 0;
const send = (
  event: string,
  payload: unknown,
  { secret = SECRET, delivery = `delivery-${++deliveries}` } = {}
) => {
  const body = JSON.stringify(payload);
  return app.call('POST', '/webhooks/github', undefined, body, {
    'x-github-event': event,
    'x-github-delivery': delivery,
    'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`,
  });
};
const repository = { name: 'sample', owner: { login: 'acme' }, private: false, default_branch: 'main' };
const pushOf = (letter: string, extra: object = {}) => ({
  ref: 'refs/heads/main',
  after: letter.repeat(40),
  repository,
  ...extra,
});
const head = async () => (await Repository.findById(repositoryId))!.headSha;

describe('pull requests and commits', () => {
  it('lists pull requests and opens one with its changed files', async () => {
    const list = await app.call('GET', `/repositories/${repositoryId}/pulls`, person.token);
    assert.equal(list.data[0].number, 7);
    assert.equal(list.data[0].from, 'sessions');
    assert.equal(list.meta.nextCursor, null);

    const one = await app.call('GET', `/repositories/${repositoryId}/pulls/7`, person.token);
    assert.equal(one.data.files[0].path, 'src/a.ts');
    assert.equal((await app.call('GET', `/repositories/${repositoryId}/pulls?state=merged`, person.token)).status, 400);
    assert.equal((await app.call('GET', `/repositories/${repositoryId}/pulls/abc`, person.token)).status, 400);
  });

  it('opens a commit, and refuses an id that is not one', async () => {
    const commit = await app.call('GET', `/repositories/${repositoryId}/commits/abc123`, person.token);
    assert.equal(commit.data.additions, 2);
    assert.ok(commit.data.message.includes('Details'));
    assert.equal(commit.data.files.length, 1);
    assert.equal((await app.call('GET', `/repositories/${repositoryId}/commits/main..dev`, person.token)).status, 400);
  });

  it('keeps them to the person who connected the repository', async () => {
    const other = await app.register('Other');
    for (const path of ['pulls', 'pulls/7', 'commits/abc123']) {
      const res = await app.call('GET', `/repositories/${repositoryId}/${path}`, other.token);
      assert.equal(res.status, 404, path);
    }
  });

  it('lists a connected account’s repositories, and searches them', async () => {
    const before = await app.call('GET', '/repositories/available', person.token);
    assert.equal(before.data.connected, false);

    connected.add(person.id);
    const all = await app.call('GET', '/repositories/available', person.token);
    assert.equal(all.data.repositories.length, 3);
    const found = await app.call('GET', '/repositories/available?q=SECRET', person.token);
    assert.deepEqual(found.data.repositories.map((r: any) => r.fullName), ['team/secret']);
    assert.equal(found.data.repositories[0].isPrivate, true);
  });
});

describe('GitHub webhooks', () => {
  it('rejects a missing or wrong signature and changes nothing', async () => {
    const before = await head();
    assert.equal((await send('push', pushOf('b'), { secret: 'not-the-secret-at-all' })).status, 401);
    const unsigned = await app.call('POST', '/webhooks/github', undefined, JSON.stringify(pushOf('b')), {
      'x-github-event': 'push',
      'x-github-delivery': 'unsigned',
    });
    assert.equal(unsigned.status, 401);
    assert.equal(await head(), before);
  });

  it('records a push once, however often it is delivered', async () => {
    const first = await send('push', pushOf('b'), { delivery: 'same' });
    assert.equal(first.data.updated, 1);
    assert.equal(await head(), 'b'.repeat(40));
    assert.equal((await send('push', pushOf('b'), { delivery: 'same' })).data.duplicate, true);
    assert.equal((await send('push', pushOf('b'))).data.updated, 0, 'same commit, new delivery');
    assert.equal(await Notification.countDocuments({ userId: person.id, title: /New commits/ }), 1);
  });

  it('ignores other branches, deleted branches and unrelated events', async () => {
    const before = await head();
    await send('push', pushOf('c', { ref: 'refs/heads/feature' }));
    await send('push', pushOf('0'));
    assert.equal((await send('issues', { action: 'opened' })).status, 200);
    assert.equal((await send('ping', { zen: 'hi' })).status, 200);
    assert.equal(await head(), before);
  });

  it('tells nothing about a private repository to someone who lost access', async () => {
    const before = await head();
    revoked.add(person.id);
    const res = await send('push', pushOf('d', { repository: { ...repository, private: true } }));
    assert.equal(res.data.updated, 0);
    assert.equal(await head(), before);
    revoked.delete(person.id);
  });

  it('marks a repository private and unlinks it from projects', async () => {
    const [board] = (await app.call('GET', '/boards', person.token)).data;
    await app.call('POST', `/boards/${board.id}/repositories`, person.token, { repositoryId });
    await RepoIndex.create({ userId: person.id, owner: 'acme', repo: 'sample' });

    await send('repository', { action: 'privatized', repository: { ...repository, private: true } });
    assert.equal((await Repository.findById(repositoryId))!.isPrivate, true);
    assert.equal((await RepoIndex.findOne({ userId: person.id }))!.isPrivate, true);
    assert.equal((await Board.findById(board.id))!.repositories.length, 0);
  });

  it('is absent when no secret is configured', async () => {
    const secret = app.env.GITHUB_WEBHOOK_SECRET;
    app.env.GITHUB_WEBHOOK_SECRET = undefined;
    assert.equal((await send('ping', {})).status, 404);
    app.env.GITHUB_WEBHOOK_SECRET = secret;
  });
});
