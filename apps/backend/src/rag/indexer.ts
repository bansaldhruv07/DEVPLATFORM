import { setTimeout as sleep } from 'node:timers/promises';
import mongoose, { HydratedDocument } from 'mongoose';
import type { AiGateway } from '../ai/usage';
import type { Env } from '../config/env';
import logger from '../config/logger';
import { AppError } from '../lib/errors';
import { AiUsage } from '../models/AiUsage';
import { Chunk } from '../models/Chunk';
import { RepoIndex, IndexStatus } from '../models/RepoIndex';
import type { Realtime } from '../realtime/events';
import type { GitHubApi } from '../services/github';
import type { GitHubFor } from '../services/githubAccess';
import { chunkFile } from './chunker';
import { embedAll, embeddingHash } from './embedding';
import { filePriority, isIndexable, languageOf } from './files';
import { redactSecrets } from './secrets';

const DOWNLOAD_CONCURRENCY = 8;

export interface IndexerDeps {
  env: Env;
  github: GitHubApi;
  githubFor?: GitHubFor;
  ai: AiGateway;
  realtime: Realtime;
  /** Overridable so tests do not really wait for quota windows. */
  wait?: (ms: number) => Promise<unknown>;
  /** Human-readable progress, kept with the job's history. */
  log?: (message: string, level?: 'info' | 'warn') => Promise<unknown>;
}

export interface Attempt {
  number: number;
  max: number;
}

/** Why an indexing run failed, and whether running it again could help. */
export class IndexError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean
  ) {
    super(message);
    this.name = 'IndexError';
  }
}

/**
 * Anything unexpected (network, database, a 5xx) may pass on a second try. A 4xx
 * such as "not found", "no source files" or a rate limit will not.
 */
export const isRetryable = (error: unknown): boolean =>
  !(error instanceof AppError) || error.status >= 500;

/** The run was cancelled, or its repository removed, while it was going. */
export class IndexCancelled extends Error {}

const IN_PROGRESS: IndexStatus[] = ['queued', 'fetching', 'embedding'];

/** Mark jobs that stopped reporting as failed, so they do not look busy for ever. */
export const failStaleIndexes = (olderThanMs: number) =>
  RepoIndex.updateMany(
    { status: { $in: IN_PROGRESS }, updatedAt: { $lte: new Date(Date.now() - olderThanMs) } },
    { status: 'failed', waiting: false, error: 'Interrupted by a server restart. Index it again.' }
  );

export const publicIndex = (index: HydratedDocument<any>) => {
  const { _id, userId, expiresAt, __v, generation, writing, ...rest } = index.toObject();
  return { id: String(_id), ...rest };
};

/** The text that gets embedded: the path gives the vector context about the code. */
export const embeddingText = (chunk: { path: string; content: string }) =>
  `File: ${chunk.path}\n\n${chunk.content}`;

/** Download a repository, split it into chunks, embed them and save the result. */
export const runIndex = async (
  indexId: string,
  deps: IndexerDeps,
  attempt: Attempt = { number: 1, max: 1 }
): Promise<void> => {
  const { env, ai, realtime, wait = sleep, log = async () => {} } = deps;
  const index = await RepoIndex.findById(indexId);
  if (!index) return; // Deleted while waiting in the queue.

  const userId = String(index.userId);
  const generation = index.generation;
  // Every save below also requires this, so a cancelled run cannot undo the cancellation.
  index.$where = { generation };
  const deadline = Date.now() + env.INDEX_TIMEOUT_SECONDS * 1000;

  /** Stop between steps if the run has been cancelled or has taken too long. */
  const checkpoint = async () => {
    if (!(await RepoIndex.exists({ _id: indexId, generation }))) throw new IndexCancelled();
    if (Date.now() > deadline) {
      const minutes = Math.ceil(env.INDEX_TIMEOUT_SECONDS / 60);
      throw new AppError(422, `Indexing took longer than ${minutes} minutes and was stopped.`);
    }
  };

  const report = async (status: IndexStatus, progress: number) => {
    index.status = status;
    index.progress = Math.round(progress);
    await index.save();
    realtime.toUser(userId, 'index:progress', publicIndex(index));
  };

  try {
    index.set({ error: undefined, waiting: false, attempts: attempt.number });
    await report('fetching', 2);

    const { owner, repo } = index;
    const github = deps.githubFor ? (await deps.githubFor(userId)).client : deps.github;
    const info = await github.getRepo(owner, repo);
    const sha = await github.getCommitSha(owner, repo, info.default_branch);
    const tree = await github.getTree(owner, repo, sha);

    const files = tree.filter((e) => e.type === 'blob' && isIndexable(e.path, e.size));
    files.sort((a, b) => filePriority(a.path) - filePriority(b.path) || a.path.localeCompare(b.path));
    const selected = files.slice(0, env.INDEX_MAX_FILES);
    await log(`Commit ${sha.slice(0, 7)}: ${selected.length} of ${files.length} supported files selected`);

    if (selected.length === 0) {
      throw new AppError(422, 'No supported source files were found in this repository.');
    }

    type Piece = { path: string; language: string; startLine: number; endLine: number; content: string; blob?: string };
    const chunks: Piece[] = [];
    let used = 0;
    let reused = 0;

    // Pieces of the files indexed last time, keyed by path and blob hash.
    const before = new Map<string, Piece[]>();
    for (const chunk of await Chunk.find({ indexId }).select('path language startLine endLine content blob -_id').lean()) {
      if (!chunk.blob) continue;
      const key = `${chunk.path}@${chunk.blob}`;
      const { path, language, startLine, endLine, content, blob } = chunk;
      before.set(key, [...(before.get(key) ?? []), { path, language, startLine, endLine, content, blob }]);
    }
    const unchanged = (file: { path: string; sha?: string }) =>
      file.sha ? before.get(`${file.path}@${file.sha}`) : undefined;

    for (let i = 0; i < selected.length && chunks.length < env.INDEX_MAX_CHUNKS; i += DOWNLOAD_CONCURRENCY) {
      const batch = selected.slice(i, i + DOWNLOAD_CONCURRENCY);
      // Only changed or new files are downloaded.
      const contents = await Promise.all(
        batch.map((file) =>
          unchanged(file) ? null : github.getFile(owner, repo, sha, file.path).catch(() => null)
        )
      );

      contents.forEach((content, n) => {
        const file = batch[n];
        const room = Math.max(env.INDEX_MAX_CHUNKS - chunks.length, 0);
        const kept = unchanged(file);
        if (kept) {
          const pieces = [...kept].sort((a, b) => a.startLine - b.startLine).slice(0, room);
          if (pieces.length === 0) return;
          used++;
          reused++;
          chunks.push(...pieces);
          return;
        }
        // A NUL byte means this is a binary file with a text extension.
        if (content === null || content.includes('\u0000')) return;
        const pieces = chunkFile(content).slice(0, room);
        if (pieces.length === 0) return;
        used++;
        chunks.push(
          ...pieces.map((piece) => ({
            path: file.path,
            language: languageOf(file.path)!,
            blob: file.sha,
            ...piece,
          }))
        );
      });

      await checkpoint();
      await report('fetching', 5 + (45 * Math.min(i + batch.length, selected.length)) / selected.length);
    }

    if (chunks.length === 0) {
      throw new AppError(422, 'Could not read any source files from this repository.');
    }
    // Reused pieces too: they may have been stored before a pattern was added.
    let redacted = 0;
    for (const chunk of chunks) {
      const clean = redactSecrets(chunk.content);
      if (clean === chunk.content) continue;
      chunk.content = clean;
      redacted++;
    }
    if (redacted) await log(`Removed what looked like credentials from ${redacted} pieces`, 'warn');
    await log(`${chunks.length} pieces of code; ${reused} unchanged files reused`);

    await report('embedding', 50);

    const inputs = chunks.map(embeddingText);
    const hashes = inputs.map((text) => embeddingHash(env.GEMINI_EMBED_MODEL, text));

    // Reuse vectors for code that has been embedded before, to save quota and time.
    const previous = await Chunk.find({ hash: { $in: hashes }, 'embedding.0': { $exists: true } })
      .select('hash embedding -_id')
      .lean();
    const known = new Map(previous.map((chunk) => [chunk.hash, chunk.embedding]));

    const missing = inputs.flatMap((_, i) => (known.has(hashes[i]) ? [] : [i]));
    await log(`Embedding ${missing.length} new pieces`);
    const startedAt = Date.now();
    const { vectors, failure } = await embedAll({
      embed: (batch) => ai.embed(batch, 'document'),
      texts: missing.map((i) => inputs[i]),
      wait: async (ms) => {
        index.waiting = true;
        await log(`Waiting ${Math.round(ms / 1000)}s for the AI rate limit`, 'warn');
        await report('embedding', index.progress);
        await wait(ms);
        await checkpoint();
        index.waiting = false;
      },
      onProgress: (done) => report('embedding', 50 + (45 * done) / missing.length),
    });
    vectors.forEach((vector, n) => known.set(hashes[missing[n]], vector));

    // Keyword search still works, so a failing embedding API does not fail the index.
    if (failure) {
      logger.warn('Embedding incomplete', { indexId, error: failure.message });
      await log(`Some pieces could not be embedded: ${failure.message}`, 'warn');
    }

    if (missing.length) {
      await AiUsage.create({
        userId,
        feature: 'index',
        model: env.GEMINI_EMBED_MODEL,
        latencyMs: Date.now() - startedAt,
        ok: !failure,
      });
    }

    await checkpoint();
    // From here the old chunks are replaced, so cancelling is refused.
    const claimed = await RepoIndex.updateOne({ _id: indexId, generation }, { writing: true });
    if (!claimed.matchedCount) throw new IndexCancelled();

    const embeddedCount = hashes.filter((hash) => known.has(hash)).length;
    const { expiresAt } = index;
    await Chunk.deleteMany({ indexId });
    await Chunk.insertMany(
      chunks.map((chunk, i) => ({
        ...chunk,
        indexId,
        hash: hashes[i],
        embedding: known.get(hashes[i]) ?? [],
        expiresAt,
      }))
    );

    index.set({
      branch: info.default_branch,
      commitSha: sha,
      description: info.description ?? '',
      mode: embeddedCount ? 'hybrid' : 'keyword',
      fileCount: used,
      reusedFiles: reused,
      chunkCount: chunks.length,
      embeddedCount,
      waiting: false,
      skippedFiles: tree.filter((e) => e.type === 'blob').length - used,
    });
    await report('ready', 100);
    await RepoIndex.updateOne({ _id: indexId, generation }, { writing: false });
    logger.info('Repository indexed', { indexId, files: used, chunks: chunks.length, embeddedCount });
  } catch (error) {
    if (error instanceof IndexCancelled || error instanceof mongoose.Error.DocumentNotFoundError) {
      throw new IndexCancelled();
    }
    await RepoIndex.updateOne({ _id: indexId, generation }, { writing: false }).catch(() => {});
    const retryable = isRetryable(error);
    const willRetry = retryable && attempt.number < attempt.max;
    const message = error instanceof AppError ? error.message : 'Indexing failed. Please try again.';
    logger.error('Indexing failed', {
      indexId,
      attempt: attempt.number,
      willRetry,
      error: (error as Error).message,
    });

    index.error = willRetry ? undefined : message;
    index.waiting = false;
    // Saving can fail too (the database may be the problem); the original error still matters.
    await report(willRetry ? 'queued' : 'failed', willRetry ? 0 : index.progress).catch(() => {});
    // Throwing is what lets the queue count the attempt and run it again.
    throw new IndexError(message, retryable);
  }
};
