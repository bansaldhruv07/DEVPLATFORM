/** Starts the real app on a throwaway database, with fake GitHub and AI. */
import assert from 'node:assert/strict';
import { createServer, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import mongoose from 'mongoose';
import { AiGateway } from '../src/ai/usage';
import { createApp } from '../src/app';
import { loadEnv } from '../src/config/env';
import type { Deps } from '../src/deps';
import { RetrieverStore } from '../src/rag/store';
import { silentRealtime } from '../src/realtime/events';
import { MemoryCache } from '../src/services/cache';
import { createTokens } from '../src/services/tokens';
import { FakeAi, fakeGitHub } from './fakes';

export interface Reply {
  status: number;
  data: any;
  meta: any;
  code?: string;
  message?: string;
}

/** `name` keeps each test file in a database of its own. */
export const startApp = async (
  name: string,
  overrides: Partial<Deps> = {},
  environment: Record<string, string> = {}
) => {
  const uri = `${process.env.TEST_MONGODB_URI ?? 'mongodb://127.0.0.1:27017/devplatform_test'}_${name}`;
  assert.match(new URL(uri).pathname, /test/, 'Refusing to run against a non-test database');
  const env = loadEnv({
    NODE_ENV: 'test',
    MONGODB_URI: uri,
    JWT_ACCESS_SECRET: 'test-access-secret',
    JWT_REFRESH_SECRET: 'test-refresh-secret',
    ...environment,
  });

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));

  const cache = new MemoryCache();
  const model = new FakeAi();
  const deps: Deps = {
    env,
    cache,
    ai: new AiGateway(model, cache, env),
    tokens: createTokens(env),
    github: fakeGitHub,
    realtime: silentRealtime,
    queue: { enqueue: async () => {}, close: async () => {} },
    retrievers: new RetrieverStore(),
    ...overrides,
  };
  const server: Server = createServer(createApp(deps));
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;

  const call = async (
    method: string,
    path: string,
    token?: string,
    body?: unknown,
    headers: Record<string, string> = {}
  ): Promise<Reply> => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await response.text();
    let json: any = {};
    try {
      json = JSON.parse(text);
    } catch {
      json = { data: text };
    }
    return { status: response.status, data: json.data, meta: json.meta, code: json.code, message: json.message };
  };

  let count = 0;
  const register = async (person: string) => {
    const res = await call('POST', '/auth/register', undefined, {
      name: person,
      email: `${name}${++count}@example.com`,
      password: 'correct-horse',
    });
    return { token: res.data.accessToken as string, id: res.data.user.id as string };
  };

  const close = async () => {
    server.closeAllConnections();
    server.close();
    if (mongoose.connection.readyState === 1) await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  };

  return { base, call, register, close, deps, model, env };
};

export type TestApp = Awaited<ReturnType<typeof startApp>>;
