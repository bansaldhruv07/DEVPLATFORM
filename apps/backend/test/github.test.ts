/** The repository browser and GitHub sign-in, with a fake GitHub. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { AiGateway } from '../src/ai/usage';
import { createApp } from '../src/app';
import { loadEnv } from '../src/config/env';
import { Repository } from '../src/models/Repository';
import { User } from '../src/models/User';
import { createInlineQueue } from '../src/queue/indexQueue';
import { RetrieverStore } from '../src/rag/store';
import { silentRealtime } from '../src/realtime/events';
import { MemoryCache } from '../src/services/cache';
import { createVault } from '../src/services/crypto';
import { GitHubClient, isSafePath, isSafeRef } from '../src/services/github';
import { createGitHubAccess } from '../src/services/githubAccess';
import type { GitHubOAuth, GitHubProfile } from '../src/services/githubOAuth';
import { createTokens } from '../src/services/tokens';
import { FakeAi, fakeGitHub } from './fakes';

const MONGO = (process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/devplatform_test') + '_github';

const env = loadEnv({
  NODE_ENV: 'test',
  MONGODB_URI: MONGO,
  JWT_ACCESS_SECRET: 'test-access-secret',
  JWT_REFRESH_SECRET: 'test-refresh-secret',
  GITHUB_CLIENT_ID: 'client',
  GITHUB_CLIENT_SECRET: 'secret',
  TOKEN_ENCRYPTION_KEY: 'k'.repeat(32),
});
const cache = new MemoryCache();

let profile: GitHubProfile = { id: 1, login: 'octo', name: 'Octo Cat', email: 'octo@example.com' };
const oauth: GitHubOAuth = {
  authorizeUrl: (state, redirectUri) => `https://github.test/authorize?state=${state}&redirect_uri=${redirectUri}`,
  exchange: async (code) => ({ accessToken: `token-for-${code}` }),
  refresh: async () => ({ accessToken: 'refreshed' }),
  profile: async () => profile,
};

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
      oauth,
      ai: new AiGateway(new FakeAi(), cache, env),
      tokens: createTokens(env),
      github: fakeGitHub,
      // Browsing uses the fake whether or not the person connected GitHub.
      githubFor: async () => ({ client: fakeGitHub, scope: 'public' }),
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

const call = async (method: string, path: string, options: { token?: string; cookie?: string; body?: unknown } = {}) => {
  const response = await fetch(`${base}${path}`, {
    method,
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.cookie ? { Cookie: options.cookie } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  const json = response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null;
  return {
    status: response.status,
    text,
    data: json?.data,
    location: response.headers.get('location'),
    cookies: response.headers.getSetCookie().map((c) => c.split(';')[0]),
  };
};

let count = 0;
const register = async (email = `gh${++count}@example.com`) => {
  const res = await call('POST', '/auth/register', { body: { name: 'Dev', email, password: 'correct-horse' } });
  assert.equal(res.status, 201);
  return {
    token: res.data.accessToken as string,
    cookie: res.cookies.find((c) => c.startsWith('dp_refresh='))!,
    id: res.data.user.id as string,
  };
};

/** Go through the two redirects as a browser would. */
const githubFlow = async (cookie?: string, link = false) => {
  const start = await call('GET', `/auth/github/start${link ? '?link=1' : ''}`, { cookie });
  assert.equal(start.status, 302);
  const stateCookie = start.cookies.find((c) => c.startsWith('dp_oauth='))!;
  const state = new URL(start.location!).searchParams.get('state')!;
  const callback = await call('GET', `/auth/github/callback?code=abc&state=${state}`, {
    cookie: [stateCookie, cookie].filter(Boolean).join('; '),
  });
  return { callback, stateCookie, state };
};

describe('repository browser', () => {
  let token: string;
  let id: string;

  before(async () => {
    ({ token } = await register());
    const res = await call('POST', '/repositories', { token, body: { url: 'https://github.com/acme/sample' } });
    assert.equal(res.status, 201, res.text);
    id = res.data.id;
  });

  it('connects a repository once and lists it', async () => {
    await call('POST', '/repositories', { token, body: { url: 'acme/sample' } });
    const list = (await call('GET', '/repositories', { token })).data;
    assert.equal(list.length, 1);
    assert.equal(list[0].defaultBranch, 'main');
    assert.equal(list[0].index, null);
  });

  it('serves branches, commits, the tree, files and the README', async () => {
    const get = async (path: string) => {
      const res = await call('GET', `/repositories/${id}${path}`, { token });
      assert.equal(res.status, 200, `${path} ${res.text}`);
      return res.data;
    };
    assert.deepEqual((await get('/branches')).map((b: { name: string }) => b.name), ['main', 'dev']);
    assert.equal((await get('/commits?ref=main'))[0].author, 'ada');
    assert.ok((await get('/tree')).entries.some((e: { path: string }) => e.path === 'src/auth.ts'));
    const file = await get('/file?path=src/auth.ts');
    assert.match(file.content, /refreshSession/);
    assert.equal(file.language, 'typescript');
    assert.match((await get('/readme')).content, /# Sample/);
  });

  it('rejects paths and branch names that try to escape the repository', async () => {
    for (const path of ['../../other/repo/main/.env', '/etc/passwd', 'src/../../x', 'a//b', './x', 'a\\b']) {
      const res = await call('GET', `/repositories/${id}/file?path=${encodeURIComponent(path)}`, { token });
      assert.equal(res.status, 400, path);
    }
    for (const ref of ['../main', 'main/..', 'a b', 'x?y']) {
      const res = await call('GET', `/repositories/${id}/tree?ref=${encodeURIComponent(ref)}`, { token });
      assert.equal(res.status, 400, ref);
    }
    assert.equal(isSafeRef('feature/new-ui'), true);
    assert.equal(isSafePath('src/[id]/page.tsx'), true);
  });

  it('keeps one person’s connected repositories private', async () => {
    const other = await register();
    for (const [method, path] of [
      ['GET', ''], ['GET', '/tree'], ['GET', '/file?path=src/auth.ts'], ['POST', '/sync'], ['DELETE', ''],
    ]) {
      const res = await call(method, `/repositories/${id}${path}`, { token: other.token });
      assert.equal(res.status, 404, `${method} ${path}`);
    }
  });

  it('never serves a private repository through the server’s own token', async () => {
    const client = new GitHubClient('server-token');
    const original = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ private: true }), { status: 200 })) as typeof fetch;
    try {
      await assert.rejects(client.getRepo('me', 'secret'), { name: 'AppError', status: 404 });
      const own = new GitHubClient('user-token', { allowPrivate: true });
      assert.equal((await own.getRepo('me', 'secret')).private, true);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('syncs and removes a repository', async () => {
    assert.equal((await call('POST', `/repositories/${id}/sync`, { token })).status, 200);
    assert.equal((await call('DELETE', `/repositories/${id}`, { token })).status, 200);
    assert.equal(await Repository.countDocuments({ _id: id }), 0);
  });
});

describe('GitHub sign-in', () => {
  it('creates an account, signs in, and never returns the token', async () => {
    const { callback } = await githubFlow();
    assert.equal(callback.location, 'http://localhost:3000/dashboard');
    const cookie = callback.cookies.find((c) => c.startsWith('dp_refresh='))!;
    const session = await call('POST', '/auth/refresh', { cookie });
    assert.equal(session.data.user.email, 'octo@example.com');

    const account = await call('GET', '/account', { token: session.data.accessToken });
    assert.equal(account.data.githubLogin, 'octo');
    assert.equal(account.data.hasPassword, false);
    assert.equal(account.text.includes('token-for'), false);

    const stored = await User.findOne({ 'github.id': 1 }).select('+github.accessToken').lean();
    assert.equal(stored!.github!.accessToken!.includes('token-for'), false, 'stored in clear');
    assert.equal(createVault(env.TOKEN_ENCRYPTION_KEY!).open(stored!.github!.accessToken!), 'token-for-abc');
  });

  it('signs the same GitHub account back in without making a second user', async () => {
    await githubFlow();
    assert.equal(await User.countDocuments({ 'github.id': 1 }), 1);
  });

  it('rejects a callback with the wrong or missing state', async () => {
    const start = await call('GET', '/auth/github/start');
    const stateCookie = start.cookies.find((c) => c.startsWith('dp_oauth='))!;
    for (const options of [{ cookie: stateCookie }, {}]) {
      const res = await call('GET', '/auth/github/callback?code=abc&state=forged', options);
      assert.match(res.location!, /\/login\?github=expired$/);
      assert.equal(res.cookies.some((c) => c.startsWith('dp_refresh=')), false);
    }
  });

  it('does not take over an existing account that has the same email', async () => {
    await register('taken@example.com');
    profile = { id: 2, login: 'other', name: null, email: 'taken@example.com' };
    const { callback } = await githubFlow();
    assert.match(callback.location!, /github=email_taken$/);
    assert.equal(await User.countDocuments({ 'github.id': 2 }), 0);
  });

  it('lets a signed-in person connect and disconnect GitHub', async () => {
    const person = await register();
    profile = { id: 3, login: 'mine', name: null, email: 'elsewhere@example.com' };
    const { callback } = await githubFlow(person.cookie, true);
    assert.match(callback.location!, /settings\?github=connected$/);
    assert.equal((await call('GET', '/account', { token: person.token })).data.githubLogin, 'mine');

    const second = await register();
    const again = await githubFlow(second.cookie, true);
    assert.match(again.callback.location!, /github=in_use$/);

    assert.equal((await call('DELETE', '/account/github', { token: person.token })).status, 200);
    assert.equal((await call('GET', '/account', { token: person.token })).data.githubLogin, null);
  });

  it('uses a connected person’s own token, and the public client otherwise', async () => {
    const vault = createVault(env.TOKEN_ENCRYPTION_KEY!);
    const access = createGitHubAccess(fakeGitHub, oauth, vault);
    const connected = await User.findOne({ 'github.id': 1 });
    assert.equal((await access(connected!.id)).scope, connected!.id);
    const plain = await register();
    assert.equal((await access(plain.id)).scope, 'public');
  });

  it('detects a tampered secret', () => {
    const vault = createVault('a'.repeat(32));
    const sealed = vault.seal('secret');
    assert.equal(vault.open(sealed), 'secret');
    const changed = sealed.slice(0, -2) + (sealed.endsWith('AA') ? 'BB' : 'AA');
    assert.throws(() => vault.open(changed));
    assert.throws(() => createVault('b'.repeat(32)).open(sealed));
  });
});
