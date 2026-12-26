/** Cancelling a run, the time limit, and what a late worker may no longer do. */
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AiGateway } from '../src/ai/usage';
import { Chunk } from '../src/models/Chunk';
import { JobRun } from '../src/models/JobRun';
import { RepoIndex } from '../src/models/RepoIndex';
import { silentRealtime } from '../src/realtime/events';
import { MemoryCache } from '../src/services/cache';
import type { GitHubApi } from '../src/services/github';
import { runTrackedIndex } from '../src/services/jobs';
import { FakeAi, fakeGitHub } from './fakes';
import { startApp, TestApp } from './harness';

/** Jobs are collected and run by hand, so that a test can act while one is going. */
const queued: Array<{ indexId: string; jobId: string }> = [];
let app: TestApp;

before(async () => {
  app = await startApp('cancel', {
    queue: { enqueue: async (indexId, jobId) => void queued.push({ indexId, jobId: jobId! }), close: async () => {} },
  });
});
after(() => app?.close());

const worker = (github: GitHubApi = fakeGitHub, environment: object = {}) => {
  const { indexId, jobId } = queued.shift()!;
  const cache = new MemoryCache();
  const env = { ...app.env, ...environment };
  return runTrackedIndex(indexId, { number: 1, max: 3 }, jobId, {
    env, github, realtime: silentRealtime, ai: new AiGateway(new FakeAi(), cache, env),
  });
};

/** GitHub that pauses on the file list until the test lets it go on. */
const paused = () => {
  let release!: () => void;
  let reached!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const waiting = new Promise<void>((resolve) => (reached = resolve));
  const github: GitHubApi = {
    ...fakeGitHub,
    getTree: async (o, r, s) => {
      reached();
      await gate;
      return fakeGitHub.getTree(o, r, s);
    },
  };
  return { github, waiting, release };
};

const start = async (token: string, url: string) => {
  const index = (await app.call('POST', '/indexes', token, { url })).data;
  const job = (await app.call('GET', '/jobs', token)).data.jobs.find((j: any) => j.indexId === index.id);
  return { indexId: index.id as string, jobId: job.id as string };
};

describe('cancelling', () => {
  let token: string;
  before(async () => {
    token = (await app.register('Kay')).token;
  });

  it('stops a queued job before it does anything', async () => {
    const { indexId, jobId } = await start(token, 'acme/queued');
    const res = await app.call('POST', `/jobs/${jobId}/cancel`, token);
    assert.equal(res.data.status, 'cancelled');
    await worker({ ...fakeGitHub, getRepo: async () => assert.fail('a cancelled job must not call GitHub') });
    assert.equal((await JobRun.findById(jobId))!.status, 'cancelled');
    assert.equal((await RepoIndex.findById(indexId))!.status, 'failed');
    assert.equal(await Chunk.countDocuments({ indexId }), 0);
  });

  it('stops a running job, which cannot then save over the cancellation', async () => {
    const { indexId, jobId } = await start(token, 'acme/running');
    const { github, waiting, release } = paused();
    const running = worker(github);
    await waiting;
    assert.equal((await app.call('POST', `/jobs/${jobId}/cancel`, token)).status, 200);
    release();
    await running;

    const job = (await JobRun.findById(jobId))!;
    assert.equal(job.status, 'cancelled');
    assert.ok(job.log.some((l) => l.message === 'Cancelled by you'));
    assert.equal((await RepoIndex.findById(indexId))!.status, 'failed');
    assert.equal(await Chunk.countDocuments({ indexId }), 0);
  });

  it('keeps the previous index usable when a re-index is cancelled', async () => {
    const { indexId } = await start(token, 'acme/again');
    await worker();
    const before = await Chunk.countDocuments({ indexId });
    assert.ok(before > 0);

    const second = await start(token, 'acme/again');
    const latest = (await app.call('GET', '/jobs', token)).data.jobs.find((j: any) => j.indexId === indexId && j.latest);
    await app.call('POST', `/jobs/${latest.id}/cancel`, token);
    await worker();
    assert.equal(second.indexId, indexId);
    const index = (await RepoIndex.findById(indexId))!;
    assert.equal(index.status, 'ready');
    assert.equal(await Chunk.countDocuments({ indexId }), before);

    const retried = await app.call('POST', `/jobs/${latest.id}/retry`, token);
    assert.equal(retried.status, 202);
    await worker();
    assert.equal((await RepoIndex.findById(indexId))!.status, 'ready');
  });

  it('refuses while results are being saved, after it has finished, and to other people', async () => {
    const { indexId, jobId } = await start(token, 'acme/writing');
    const other = (await app.register('Mal')).token;
    assert.equal((await app.call('POST', `/jobs/${jobId}/cancel`, other)).status, 404);

    await RepoIndex.updateOne({ _id: indexId }, { writing: true });
    const late = await app.call('POST', `/jobs/${jobId}/cancel`, token);
    assert.equal(late.status, 409);
    assert.equal(late.code, 'too_late');
    await RepoIndex.updateOne({ _id: indexId }, { writing: false });

    await worker();
    assert.equal((await app.call('POST', `/jobs/${jobId}/cancel`, token)).status, 400);
    const view = (await app.call('GET', `/indexes/${indexId}`, token)).data;
    assert.equal(view.writing, undefined);
    assert.equal(view.generation, undefined);
  });

  it('fails a run that goes past the time limit, without trying it again', async () => {
    const { indexId, jobId } = await start(token, 'acme/slow');
    const slow: GitHubApi = {
      ...fakeGitHub,
      getFile: async (o, r, s, path) => {
        await new Promise((resolve) => setTimeout(resolve, 30));
        return fakeGitHub.getFile(o, r, s, path);
      },
    };
    await assert.rejects(worker(slow, { INDEX_TIMEOUT_SECONDS: 0.01 }), /took longer/);
    assert.equal((await JobRun.findById(jobId))!.status, 'failed');
    assert.equal((await RepoIndex.findById(indexId))!.status, 'failed');
  });
});
