import { setTimeout as sleep } from 'node:timers/promises';
import type { HydratedDocument } from 'mongoose';
import type { AiGateway } from '../ai/usage';
import type { Env } from '../config/env';
import logger from '../config/logger';
import { AppError } from '../lib/errors';
import { AiUsage } from '../models/AiUsage';
import { Chunk } from '../models/Chunk';
import { RepoIndex, IndexStatus } from '../models/RepoIndex';
import type { Realtime } from '../realtime/events';
import type { GitHubApi } from '../services/github';
import { chunkFile } from './chunker';
import { embedAll, embeddingHash } from './embedding';
import { filePriority, isIndexable, languageOf } from './files';

const DOWNLOAD_CONCURRENCY = 8;

export interface IndexerDeps {
  env: Env;
  github: GitHubApi;
  ai: AiGateway;
  realtime: Realtime;
  /** Overridable so tests do not really wait for quota windows. */
  wait?: (ms: number) => Promise<unknown>;
}

export const publicIndex = (index: HydratedDocument<any>) => {
  const { _id, userId, expiresAt, __v, ...rest } = index.toObject();
  return { id: String(_id), ...rest };
};

/** The text that gets embedded: the path gives the vector context about the code. */
export const embeddingText = (chunk: { path: string; content: string }) =>
  `File: ${chunk.path}\n\n${chunk.content}`;

/** Download a repository, split it into chunks, embed them and save the result. */
export const runIndex = async (indexId: string, deps: IndexerDeps): Promise<void> => {
  const { env, github, ai, realtime, wait = sleep } = deps;
  const index = await RepoIndex.findById(indexId);
  if (!index) return; // Deleted while waiting in the queue.

  const userId = String(index.userId);

  const report = async (status: IndexStatus, progress: number) => {
    index.status = status;
    index.progress = Math.round(progress);
    await index.save();
    realtime.toUser(userId, 'index:progress', publicIndex(index));
  };

  try {
    index.set({ error: undefined, waiting: false });
    await report('fetching', 2);

    const { owner, repo } = index;
    const info = await github.getRepo(owner, repo);
    const sha = await github.getCommitSha(owner, repo, info.default_branch);
    const tree = await github.getTree(owner, repo, sha);

    const files = tree.filter((e) => e.type === 'blob' && isIndexable(e.path, e.size));
    files.sort((a, b) => filePriority(a.path) - filePriority(b.path) || a.path.localeCompare(b.path));
    const selected = files.slice(0, env.INDEX_MAX_FILES);

    if (selected.length === 0) {
      throw new AppError(422, 'No supported source files were found in this repository.');
    }

    const chunks: Array<{ path: string; language: string; startLine: number; endLine: number; content: string }> = [];
    let used = 0;

    for (let i = 0; i < selected.length && chunks.length < env.INDEX_MAX_CHUNKS; i += DOWNLOAD_CONCURRENCY) {
      const batch = selected.slice(i, i + DOWNLOAD_CONCURRENCY);
      const contents = await Promise.all(
        batch.map((file) => github.getFile(owner, repo, sha, file.path).catch(() => null))
      );

      contents.forEach((content, n) => {
        // A NUL byte means this is a binary file with a text extension.
        if (content === null || content.includes('\u0000')) return;
        const room = env.INDEX_MAX_CHUNKS - chunks.length;
        const pieces = chunkFile(content).slice(0, Math.max(room, 0));
        if (pieces.length === 0) return;
        used++;
        const path = batch[n].path;
        chunks.push(...pieces.map((piece) => ({ path, language: languageOf(path)!, ...piece })));
      });

      await report('fetching', 5 + (45 * Math.min(i + batch.length, selected.length)) / selected.length);
    }

    if (chunks.length === 0) {
      throw new AppError(422, 'Could not read any source files from this repository.');
    }

    await report('embedding', 50);

    const inputs = chunks.map(embeddingText);
    const hashes = inputs.map((text) => embeddingHash(env.GEMINI_EMBED_MODEL, text));

    // Reuse vectors for code that has been embedded before, to save quota and time.
    const previous = await Chunk.find({ hash: { $in: hashes }, 'embedding.0': { $exists: true } })
      .select('hash embedding -_id')
      .lean();
    const known = new Map(previous.map((chunk) => [chunk.hash, chunk.embedding]));

    const missing = inputs.flatMap((_, i) => (known.has(hashes[i]) ? [] : [i]));
    const startedAt = Date.now();
    const { vectors, failure } = await embedAll({
      embed: (batch) => ai.embed(batch, 'document'),
      texts: missing.map((i) => inputs[i]),
      wait: async (ms) => {
        index.waiting = true;
        await report('embedding', index.progress);
        await wait(ms);
        index.waiting = false;
      },
      onProgress: (done) => report('embedding', 50 + (45 * done) / missing.length),
    });
    vectors.forEach((vector, n) => known.set(hashes[missing[n]], vector));

    // Keyword search still works, so a failing embedding API does not fail the index.
    if (failure) logger.warn('Embedding incomplete', { indexId, error: failure.message });

    if (missing.length) {
      await AiUsage.create({
        userId,
        feature: 'index',
        model: env.GEMINI_EMBED_MODEL,
        latencyMs: Date.now() - startedAt,
        ok: !failure,
      });
    }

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
      chunkCount: chunks.length,
      embeddedCount,
      waiting: false,
      skippedFiles: tree.filter((e) => e.type === 'blob').length - used,
    });
    await report('ready', 100);
    logger.info('Repository indexed', { indexId, files: used, chunks: chunks.length, embeddedCount });
  } catch (error) {
    logger.error('Indexing failed', { indexId, error: (error as Error).message });
    index.error = error instanceof AppError ? error.message : 'Indexing failed. Please try again.';
    index.waiting = false;
    await report('failed', index.progress);
  }
};
