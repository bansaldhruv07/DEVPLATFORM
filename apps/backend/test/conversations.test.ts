/** Saved conversations, and keeping credentials out of the index. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AiGateway } from '../src/ai/usage';
import { Chunk } from '../src/models/Chunk';
import { Conversation } from '../src/models/Conversation';
import { runIndex } from '../src/rag/indexer';
import { isIndexable } from '../src/rag/files';
import { redactSecrets } from '../src/rag/secrets';
import { createInlineQueue } from '../src/queue/indexQueue';
import { silentRealtime } from '../src/realtime/events';
import { MemoryCache } from '../src/services/cache';
import type { GitHubApi } from '../src/services/github';
import { FakeAi, fakeGitHub, FILES } from './fakes';
import { startApp, TestApp } from './harness';

// Built from parts, so that this file does not itself look like it holds a key.
const AWS_KEY = 'AKIA' + 'ABCDEFGHIJKLMNOP';
const github: GitHubApi = {
  ...fakeGitHub,
  getTree: async () => [
    ...(await fakeGitHub.getTree('a', 'b', 'c')),
    { path: 'src/config.ts', type: 'blob', size: 80, sha: 'config' },
    { path: 'credentials.json', type: 'blob', size: 20, sha: 'credentials' },
  ],
  getFile: async (o, r, s, path) => {
    if (path === 'src/config.ts') return `// refreshSession settings\nexport const key = '${AWS_KEY}';\n`;
    assert.notEqual(path, 'credentials.json', 'a credentials file must not even be downloaded');
    return FILES[path];
  },
};

let app: TestApp;
let person: { token: string; id: string };
let indexId: string;

before(async () => {
  const cache = new MemoryCache();
  let queue: ReturnType<typeof createInlineQueue>;
  app = await startApp('conversations', {
    cache,
    github,
    queue: {
      enqueue: async (id) => {
        await runIndex(id, { env: app.env, github, ai: new AiGateway(new FakeAi(), cache, app.env), realtime: silentRealtime });
      },
      close: async () => {},
    },
  });
  person = await app.register('Ada');
  indexId = (await app.call('POST', '/indexes', person.token, { url: 'acme/sample' })).data.id;
});
after(() => app?.close());

const ask = async (token: string, body: object) => {
  const res = await app.call('POST', `/indexes/${indexId}/ask`, token, body);
  if (res.status !== 200) return { res, done: undefined };
  const last = String(res.data).trim().split('\n\n').at(-1)!;
  return { res, done: JSON.parse(last.slice(last.indexOf('data: ') + 6)) };
};

describe('credentials stay out of the index', () => {
  it('blanks common kinds of secret and keeps line numbers', () => {
    const token = 'ghp_' + 'a1'.repeat(20);
    const pem = ['-----BEGIN RSA ' + 'PRIVATE KEY-----', 'MIIEowIBAAKCAQEA', '-----END RSA ' + 'PRIVATE KEY-----'].join('\n');
    const input = [
      `const aws = '${AWS_KEY}';`,
      `const gh = "${token}";`,
      `apiKey: 'Zx81kd93Lm20qPa77vB1'`,
      'mongodb://admin:hunter2pass@db.internal:27017/app',
      pem,
    ].join('\n');
    const output = redactSecrets(input);
    for (const secret of [AWS_KEY, token, 'Zx81kd93Lm20qPa77vB1', 'hunter2pass', 'MIIEowIBAAKCAQEA']) {
      assert.ok(!output.includes(secret), secret);
    }
    assert.equal(output.split('\n').length, input.split('\n').length);
    assert.ok(output.includes('mongodb://admin:[redacted]@db.internal'));
  });

  it('leaves ordinary code alone', () => {
    const code = [
      'const token = req.headers.authorization;',
      "password: z.string().min(8, 'Password must be at least 8 characters')",
      "const tokenPath = 'config/token.json';",
      'const url = `mongodb://${user}:${password}@host`;',
      "apiKey: 'your-api-key-here'",
    ].join('\n');
    assert.equal(redactSecrets(code), code);
  });

  it('skips files that exist to hold credentials', () => {
    for (const path of ['credentials.json', 'config/secrets.yaml', 'certs/server.pem', '.npmrc', 'id_rsa', 'gcp-service-account.json', '.env.local']) {
      assert.equal(isIndexable(path), false, path);
    }
    assert.equal(isIndexable('src/credentials.ts'), true, 'source code about credentials stays');
  });

  it('stores only the redacted text', async () => {
    const stored = await Chunk.find({ path: 'src/config.ts' });
    assert.equal(stored.length, 1);
    assert.ok(stored[0].content.includes('[redacted]'));
    assert.ok(!stored[0].content.includes(AWS_KEY));
    assert.equal(await Chunk.countDocuments({ path: 'credentials.json' }), 0);
  });
});

describe('saved conversations', () => {
  let id: string;

  it('saves a question and its evidence, and continues from what the server kept', async () => {
    const first = await ask(person.token, { question: 'Where is refreshSession defined?' });
    id = first.done.conversationId;
    assert.ok(id);

    const second = await ask(person.token, {
      question: 'And who calls it?',
      conversationId: id,
      history: [{ role: 'model', text: 'a made-up answer' }],
    });
    assert.equal(second.done.conversationId, id);

    const saved = (await app.call('GET', `/conversations/${id}`, person.token)).data;
    assert.equal(saved.title, 'Where is refreshSession defined?');
    assert.deepEqual(saved.exchanges.map((e: any) => e.question), ['Where is refreshSession defined?', 'And who calls it?']);
    assert.match(saved.exchanges[0].answer, /Sessions are renewed/);
    assert.ok(saved.exchanges[0].retrieval.sources.length > 0);

    const list = await app.call('GET', `/conversations?indexId=${indexId}`, person.token);
    assert.equal(list.data.length, 1);
  });

  it('cannot be read, continued or deleted by anyone else', async () => {
    const other = await app.register('Eve');
    assert.equal((await app.call('GET', `/conversations/${id}`, other.token)).status, 404);
    assert.equal((await app.call('DELETE', `/conversations/${id}`, other.token)).status, 404);
    assert.equal((await app.call('GET', '/conversations', other.token)).data.length, 0);
    const mine = (await app.call('POST', '/indexes', other.token, { url: 'acme/sample' })).data.id;
    const res = await app.call('POST', `/indexes/${mine}/ask`, other.token, { question: 'What did she ask?', conversationId: id });
    assert.equal(res.status, 404);
  });

  it('keeps nothing when the model fails', async () => {
    const stream = app.model.stream.bind(app.model);
    app.model.stream = async function* () {
      throw new Error('model down');
    };
    const res = await app.call('POST', `/indexes/${indexId}/ask`, person.token, { question: 'Will this be saved?' });
    assert.match(String(res.data), /event: error/);
    app.model.stream = stream;
    assert.equal(await Conversation.countDocuments({ userId: person.id }), 1);
  });

  it('is removed with the repository index', async () => {
    assert.equal((await app.call('DELETE', `/indexes/${indexId}`, person.token)).status, 200);
    assert.equal(await Conversation.countDocuments({ userId: person.id }), 0);
  });
});
