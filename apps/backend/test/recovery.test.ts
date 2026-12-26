/** Password reset, email confirmation, the mail adapter and what gets logged. */
import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, IncomingMessage, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { AiGateway } from '../src/ai/usage';
import { createApp } from '../src/app';
import { loadEnv } from '../src/config/env';
import logger from '../src/config/logger';
import { requestLogger } from '../src/middleware/requestLogger';
import { EmailToken } from '../src/models/EmailToken';
import { User } from '../src/models/User';
import { createInlineQueue } from '../src/queue/indexQueue';
import { RetrieverStore } from '../src/rag/store';
import { silentRealtime } from '../src/realtime/events';
import { MemoryCache } from '../src/services/cache';
import { createMailer, createResendMailer, Email, Mailer } from '../src/services/mailer';
import { createTokens } from '../src/services/tokens';
import { FakeAi, fakeGitHub } from './fakes';

const MONGO = (process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/devplatform_test') + '_recovery';
const base = {
  NODE_ENV: 'test',
  MONGODB_URI: MONGO,
  JWT_ACCESS_SECRET: 'test-access-secret',
  JWT_REFRESH_SECRET: 'test-refresh-secret',
  CLIENT_URL: 'https://app.example.com',
};
const env = loadEnv(base);

const outbox: Email[] = [];
const disconnected: string[] = [];
const collecting: Mailer = { send: async (email) => void outbox.push(email) };

let server: Server;
let url: string;

/** A fresh app, so that each test starts with its own rate-limit counters. */
const start = async (mailer: Mailer | undefined) => {
  server?.close();
  const cache = new MemoryCache();
  const app = createApp({
    env, cache, mailer,
    ai: new AiGateway(new FakeAi(), cache, env),
    tokens: createTokens(env),
    github: fakeGitHub,
    realtime: { ...silentRealtime, disconnectUser: (id) => void disconnected.push(id) },
    queue: createInlineQueue(async () => {}),
    retrievers: new RetrieverStore(),
  });
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
};

before(async () => {
  assert.match(new URL(MONGO).pathname, /test/, 'Refusing to run against a non-test database');
  await mongoose.connect(MONGO, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
});

beforeEach(async () => {
  await mongoose.connection.db!.collection('users').deleteMany({});
  await EmailToken.deleteMany({});
  outbox.length = 0;
  disconnected.length = 0;
  await start(collecting);
});

after(async () => {
  server?.close();
  if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
  const response = await fetch(`${url}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: response.status,
    body: (await response.json()) as any,
    cookie: (response.headers.get('set-cookie') ?? '').split(';')[0],
  };
};

/** Mail is sent after the reply, so give it a moment to arrive. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 250));
const nextMail = async (count = 1) => {
  for (let i = 0; i < 100 && outbox.length < count; i++) await new Promise((r) => setTimeout(r, 20));
  assert.equal(outbox.length, count, 'emails sent');
  return outbox[count - 1];
};
const tokenIn = (email: Email) => {
  const match = email.text.match(/https:\/\/app\.example\.com\/[a-z-]+#token=([\w-]+)/);
  assert.ok(match, 'the email carries a link to this site, with the token after the #');
  return match[1];
};

const PASSWORD = 'first-password-1';
const register = async (email = 'ada@example.com') => {
  const sent = outbox.length;
  const reply = await call('POST', '/auth/register', { name: 'Ada', email, password: PASSWORD });
  assert.equal(reply.status, 201);
  await nextMail(sent + 1);
  const auth = { Authorization: `Bearer ${reply.body.data.accessToken}` };
  return { auth, cookie: reply.cookie, id: reply.body.data.user.id as string };
};
const login = (password: string, email = 'ada@example.com') => call('POST', '/auth/login', { email, password });
const resetLink = async (email = 'ada@example.com') => {
  const before = outbox.length;
  assert.equal((await call('POST', '/auth/password/forgot', { email })).status, 200);
  return tokenIn(await nextMail(before + 1));
};

describe('email confirmation', () => {
  it('confirms an address once, from the link sent at sign-up', async () => {
    const ada = await register();
    assert.equal(outbox[0].to, 'ada@example.com');
    assert.equal((await call('GET', '/account', undefined, ada.auth)).body.data.emailVerified, false);

    const token = tokenIn(outbox[0]);
    assert.equal((await call('POST', '/auth/email/verify', { token })).status, 200);
    assert.equal((await call('GET', '/account', undefined, ada.auth)).body.data.emailVerified, true);
    assert.equal((await call('POST', '/auth/email/verify', { token })).status, 400);
  });

  it('stores only a hash of the token', async () => {
    await register();
    const stored = await EmailToken.findOne().lean();
    assert.ok(stored);
    assert.ok(!JSON.stringify(stored).includes(tokenIn(outbox[0])));
  });

  it('sends a new link on request, which replaces the old one', async () => {
    const ada = await register();
    const first = tokenIn(outbox[0]);
    assert.equal((await call('POST', '/auth/email/resend', {})).status, 401);
    assert.equal((await call('POST', '/auth/email/resend', {}, ada.auth)).body.data.sent, true);
    const second = tokenIn(await nextMail(2));

    assert.equal((await call('POST', '/auth/email/verify', { token: first })).status, 400);
    assert.equal((await call('POST', '/auth/email/verify', { token: second })).status, 200);
    assert.equal((await call('POST', '/auth/email/resend', {}, ada.auth)).body.data.sent, false);
  });

  it('sends nothing for a demo account', async () => {
    const demo = await call('POST', '/auth/demo');
    const auth = { Authorization: `Bearer ${demo.body.data.accessToken}` };
    assert.equal((await call('POST', '/auth/email/resend', {}, auth)).body.data.sent, false);
    await call('POST', '/auth/password/forgot', { email: demo.body.data.user.email });
    await settle();
    assert.equal(outbox.length, 0);
  });

  it('will not accept a confirmation link as a password reset', async () => {
    await register();
    const reply = await call('POST', '/auth/password/reset', {
      token: tokenIn(outbox[0]),
      password: 'second-password-2',
    });
    assert.equal(reply.status, 400);
    assert.equal((await login(PASSWORD)).status, 200);
  });
});

describe('password reset', () => {
  it('gives the same answer whether or not the account exists', async () => {
    await register();
    const known = await call('POST', '/auth/password/forgot', { email: 'ADA@example.com ' });
    const unknown = await call('POST', '/auth/password/forgot', { email: 'nobody@example.com' });
    assert.deepEqual([known.status, known.body], [unknown.status, unknown.body]);
    await settle();
    assert.equal(outbox.length, 2); // Sign-up, then one reset.
  });

  it('changes the password, ends every session and works only once', async () => {
    const ada = await register();
    const token = await resetLink();
    const reply = await call('POST', '/auth/password/reset', { token, password: 'second-password-2' });
    assert.equal(reply.status, 200);

    assert.equal((await login(PASSWORD)).status, 401);
    assert.equal((await login('second-password-2')).status, 200);
    assert.equal((await call('POST', '/auth/refresh', {}, { Cookie: ada.cookie })).status, 401);
    assert.deepEqual(disconnected, [ada.id]);
    assert.equal((await User.findById(ada.id))!.emailVerified, true);

    const again = await call('POST', '/auth/password/reset', { token, password: 'third-password-3' });
    assert.equal(again.status, 400);
  });

  it('refuses an expired link, and one replaced by a newer link', async () => {
    await register();
    const old = await resetLink();
    const newer = await resetLink();
    const use = (token: string) => call('POST', '/auth/password/reset', { token, password: 'second-password-2' });
    assert.equal((await use(old)).status, 400);

    await EmailToken.updateMany({ purpose: 'reset' }, { expiresAt: new Date(Date.now() - 1000) });
    assert.equal((await use(newer)).status, 400);
    assert.equal((await login(PASSWORD)).status, 200);
  });

  it('cannot be undone by an older link after the password was changed', async () => {
    const ada = await register();
    const token = await resetLink();
    const changed = await call(
      'POST',
      '/account/password',
      { currentPassword: PASSWORD, newPassword: 'second-password-2' },
      ada.auth
    );
    assert.equal(changed.status, 200);
    const reply = await call('POST', '/auth/password/reset', { token, password: 'third-password-3' });
    assert.equal(reply.status, 400);
  });

  it('drops a GitHub connection made before the address was ever confirmed', async () => {
    // Someone signs up with another person's address and links their own GitHub.
    const squatter = await register();
    await User.updateOne({ _id: squatter.id }, { 'github.id': 7, 'github.login': 'squatter' });

    const token = await resetLink();
    await call('POST', '/auth/password/reset', { token, password: 'owners-password-1' });
    const user = await User.findById(squatter.id).lean();
    assert.equal(user!.github?.id, undefined);
  });

  it('keeps the GitHub connection of a confirmed account', async () => {
    const ada = await register();
    await User.updateOne({ _id: ada.id }, { emailVerified: true, 'github.id': 8, 'github.login': 'ada' });
    const token = await resetLink();
    await call('POST', '/auth/password/reset', { token, password: 'second-password-2' });
    assert.equal((await User.findById(ada.id))!.github?.id, 8);
  });

  it('limits how often one address can be sent a link', async () => {
    await register();
    const ask = () => call('POST', '/auth/password/forgot', { email: 'ada@example.com' });
    for (let i = 0; i < 3; i++) assert.equal((await ask()).status, 200);
    assert.equal((await ask()).status, 429);
  });

  it('removes pending links when the account is deleted', async () => {
    const ada = await register();
    await resetLink();
    assert.equal((await call('DELETE', '/account', { password: PASSWORD }, ada.auth)).status, 200);
    assert.equal(await EmailToken.countDocuments(), 0);
  });
});

describe('password length', () => {
  it('counts bytes, because bcrypt ignores everything after the 72nd', async () => {
    const attempt = (email: string, password: string) =>
      call('POST', '/auth/register', { name: 'Ada', email, password });
    assert.equal((await attempt('a@example.com', 'é'.repeat(40))).status, 400); // 40 characters, 80 bytes
    assert.equal((await attempt('b@example.com', 'x'.repeat(73))).status, 400);
    assert.equal((await attempt('c@example.com', 'x'.repeat(72))).status, 201);
  });
});

describe('without working email', () => {
  it('says the features are off, and sign-up still works', async () => {
    await start(undefined);
    assert.equal((await call('GET', '/auth/providers')).body.data.email, false);
    const reply = await call('POST', '/auth/register', { name: 'Ada', email: 'ada@example.com', password: PASSWORD });
    assert.equal(reply.status, 201);
    const forgot = await call('POST', '/auth/password/forgot', { email: 'ada@example.com' });
    assert.deepEqual([forgot.status, forgot.body.code], [503, 'email_unavailable']);
  });

  it('does not let a failing provider block sign-up, and reports a failed resend', async () => {
    await start({ send: async () => Promise.reject(new Error('provider down')) });
    const reply = await call('POST', '/auth/register', { name: 'Ada', email: 'ada@example.com', password: PASSWORD });
    assert.equal(reply.status, 201);
    const auth = { Authorization: `Bearer ${reply.body.data.accessToken}` };
    assert.equal((await call('POST', '/auth/email/resend', {}, auth)).status, 502);
    assert.equal((await call('POST', '/auth/password/forgot', { email: 'ada@example.com' })).status, 200);
  });
});

describe('mail configuration and delivery', () => {
  it('rejects half a configuration', () => {
    assert.throws(() => loadEnv({ ...base, RESEND_API_KEY: 'key' }), /RESEND_API_KEY and MAIL_FROM/);
    assert.throws(() => loadEnv({ ...base, MAIL_FROM: 'a@example.com' }), /RESEND_API_KEY and MAIL_FROM/);
  });

  it('never prints links in production', () => {
    const production = { ...env, NODE_ENV: 'production' as const };
    assert.equal(createMailer(production), undefined);
    assert.ok(createMailer({ ...env, NODE_ENV: 'development' }));
    assert.ok(createMailer({ ...production, RESEND_API_KEY: 'key', MAIL_FROM: 'a@example.com' }));
  });

  it('sends the request the provider expects, and reports a refusal without the address', async () => {
    let seen: { headers: IncomingMessage['headers']; body: unknown } | undefined;
    let status = 200;
    const provider = createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        seen = { headers: req.headers, body: JSON.parse(raw) };
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end('{"message":"ada@example.com is not allowed"}');
      });
    });
    await new Promise<void>((resolve) => provider.listen(0, resolve));
    const mailer = createResendMailer(
      'secret-key',
      'DevPlatform <no-reply@example.com>',
      `http://127.0.0.1:${(provider.address() as AddressInfo).port}/emails`
    );
    const email = { to: 'ada@example.com', subject: 'Hello', text: 'Body' };

    try {
      await mailer.send(email);
      assert.equal(seen!.headers.authorization, 'Bearer secret-key');
      assert.deepEqual(seen!.body, {
        from: 'DevPlatform <no-reply@example.com>',
        to: ['ada@example.com'],
        subject: 'Hello',
        text: 'Body',
      });

      status = 403;
      await assert.rejects(mailer.send(email), (error: Error) => {
        assert.match(error.message, /403/);
        assert.ok(!error.message.includes('ada@'));
        return true;
      });
    } finally {
      provider.close();
    }
  });
});

describe('request logging', () => {
  it('records the path without its query string', () => {
    const logged: unknown[] = [];
    const original = logger.info;
    logger.info = ((...args: unknown[]) => void logged.push(args)) as unknown as typeof logger.info;
    try {
      let finish = () => {};
      const res = {
        locals: {},
        statusCode: 302,
        setHeader() {},
        on: (_event: string, listener: () => void) => (finish = listener),
      };
      const req = { method: 'GET', originalUrl: '/api/v1/auth/github/callback?code=one-time-code&state=abc', ip: '::1' };
      requestLogger(req as never, res as never, () => {});
      finish();
    } finally {
      logger.info = original;
    }
    const line = JSON.stringify(logged);
    assert.ok(line.includes('/api/v1/auth/github/callback'));
    assert.ok(!line.includes('one-time-code'));
  });
});
