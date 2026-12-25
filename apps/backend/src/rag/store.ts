import { Chunk } from '../models/Chunk';
import { Retriever } from './retriever';

const MAX_CACHED = 5;

/**
 * Keeps recently searched repositories in memory so each question does not reload
 * thousands of vectors. Entries are keyed by version, so re-indexing replaces them.
 */
export class RetrieverStore {
  private readonly cache = new Map<string, { version: number; retriever: Retriever }>();

  async load(indexId: string, version: number): Promise<Retriever> {
    const cached = this.cache.get(indexId);

    if (cached?.version === version) {
      // Re-insert to mark as most recently used (a Map keeps insertion order).
      this.cache.delete(indexId);
      this.cache.set(indexId, cached);
      return cached.retriever;
    }

    const chunks = await Chunk.find({ indexId })
      .select('path language startLine endLine content embedding -_id')
      .sort({ path: 1, startLine: 1 })
      .lean();
    const retriever = new Retriever(chunks);

    this.cache.delete(indexId);
    this.cache.set(indexId, { version, retriever });
    if (this.cache.size > MAX_CACHED) this.cache.delete(this.cache.keys().next().value!);

    return retriever;
  }

  forget(indexId: string) {
    this.cache.delete(indexId);
  }
}
