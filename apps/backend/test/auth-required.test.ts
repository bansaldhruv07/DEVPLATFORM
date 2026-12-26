/** Every private route refuses a request without a valid session. Add new routes here. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import jwt from 'jsonwebtoken';
import { AiGateway } from '../src/ai/usage';
import { createApp } from '../src/app';
import { loadEnv } from '../src/config/env';
import { RetrieverStore } from '../src/rag/store';
import { silentRealtime } from '../src/realtime/events';
import { MemoryCache } from '../src/services/cache';
import { createTokens } from '../src/services/tokens';
import { FakeAi, fakeGitHub } from './fakes';

const env = loadEnv({
  NODE_ENV: 'test',
  MONGODB_URI: 'mongodb://127.0.0.1:27017/unused_test',
  JWT_ACCESS_SECRET: 'test-access-secret',
  JWT_REFRESH_SECRET: 'test-refresh-secret',
});
const cache = new MemoryCache();
const ID = '0123456789abcdef01234567';

const PRIVATE = `
GET /account
PATCH /account
POST /account/password
DELETE /account/github
DELETE /account
GET /activity
POST /jobs/${ID}/cancel
GET /conversations
GET /conversations/${ID}
DELETE /conversations/${ID}
GET /repositories/available
GET /repositories/${ID}/pulls
GET /repositories/${ID}/pulls/1
GET /repositories/${ID}/commits/abc123
GET /analyses
GET /analyses/${ID}
DELETE /analyses/${ID}
POST /analyses/documents/${ID}
POST /analyses/issues/${ID}
GET /auth/sessions
DELETE /auth/sessions/${ID}
POST /auth/logout-all
POST /auth/email/resend
GET /boards
POST /boards
POST /boards/join
GET /boards/${ID}
PATCH /boards/${ID}
DELETE /boards/${ID}
POST /boards/${ID}/invite
DELETE /boards/${ID}/invite
PATCH /boards/${ID}/members/${ID}
DELETE /boards/${ID}/members/${ID}
POST /boards/${ID}/repositories
DELETE /boards/${ID}/repositories/acme/sample
POST /boards/${ID}/tasks
POST /boards/${ID}/tasks/bulk
PATCH /tasks/${ID}
DELETE /tasks/${ID}
POST /code/explain
POST /code/debug
POST /planner
GET /indexes
POST /indexes
GET /indexes/${ID}
DELETE /indexes/${ID}
POST /indexes/${ID}/ask
GET /insights
GET /jobs
GET /jobs/${ID}
POST /jobs/${ID}/retry
GET /notifications
POST /notifications/read
POST /repos/health
POST /repos/summary
GET /repositories
POST /repositories
GET /repositories/${ID}
POST /repositories/${ID}/sync
DELETE /repositories/${ID}
GET /repositories/${ID}/branches
GET /repositories/${ID}/commits
GET /repositories/${ID}/tree
GET /repositories/${ID}/file
GET /repositories/${ID}/readme
GET /reviews
POST /reviews
GET /reviews/${ID}
DELETE /reviews/${ID}
`
  .trim()
  .split('\n')
  .map((line) => line.split(' '));

let server: Server;
let base: string;

before(async () => {
  server = createServer(
    createApp({
      env, cache,
      ai: new AiGateway(new FakeAi(), cache, env),
      queue: { enqueue: async () => {}, close: async () => {} },
      realtime: silentRealtime,
      tokens: createTokens(env),
      github: fakeGitHub,
      retrievers: new RetrieverStore(),
    })
  );
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
});

after(() => {
  server?.close();
});

/** No database is connected: a request that got past authentication would not answer 401. */
const statuses = async (authorization?: string) => {
  const wrong: string[] = [];
  for (const [method, path] of PRIVATE) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: authorization ? { Authorization: authorization } : {},
      signal: AbortSignal.timeout(2000),
    });
    if (response.status !== 401) wrong.push(`${method} ${path} → ${response.status}`);
  }
  return wrong;
};

describe('private routes', () => {
  it('refuse a request with no token', async () => {
    assert.deepEqual(await statuses(), []);
  });

  it('refuse a token signed with another secret', async () => {
    const forged = jwt.sign({ userId: ID, sid: ID }, 'not-the-secret', { expiresIn: '5m' });
    assert.deepEqual(await statuses(`Bearer ${forged}`), []);
  });
});
