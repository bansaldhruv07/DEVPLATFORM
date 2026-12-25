import { Bm25Index } from './bm25';
import { reciprocalRankFusion } from './fusion';
import { tokenize } from './tokenize';
import { dot } from './vector';

export interface SearchDocument {
  path: string;
  language: string;
  startLine: number;
  endLine: number;
  content: string;
  embedding: number[];
}

export type Strategy = 'hybrid' | 'keyword' | 'vector';

export interface Hit {
  document: SearchDocument;
  score: number;
  /** 1-based position in each ranking, or null if that ranking did not return it. */
  keywordRank: number | null;
  vectorRank: number | null;
  similarity: number | null;
}

interface SearchOptions {
  limit?: number;
  /** Stops one large file from filling every slot. */
  perFile?: number;
  strategy?: Strategy;
  /** Always include the best parts of this file, for questions about it. */
  focusPath?: string;
}

const CANDIDATES = 40;
const LOOKUP_MAX_WORDS = 4;
// camelCase, snake_case, CONSTANT_CASE, call(), dotted.names or kebab-Header-Names.
const IDENTIFIER = /[a-z][A-Z]|[A-Za-z0-9]_[A-Za-z0-9]|\w\(\)?|\w\.\w|\b[A-Z][a-z]*-[A-Z]/;

/**
 * Pick the ranking from the shape of the query. The evaluation (src/eval) showed
 * vector search ranking plain-language questions better than equal-weight fusion,
 * while fusion did slightly better on short lookups of an exact name.
 */
export const chooseStrategy = (query: string): 'vector' | 'hybrid' => {
  const words = query.trim().split(/\s+/);
  return words.length <= LOOKUP_MAX_WORDS && IDENTIFIER.test(query) ? 'hybrid' : 'vector';
};

/**
 * Search over the chunks of one repository.
 * Keyword search finds exact identifiers; vector search finds code that means the
 * same thing in different words; hybrid fuses the two rankings.
 */
export class Retriever {
  private readonly keywords: Bm25Index;

  constructor(readonly documents: SearchDocument[]) {
    this.keywords = new Bm25Index(
      documents.map((doc) => {
        const path = tokenize(doc.path);
        // The path is counted twice: a file's name says a lot about its contents.
        return [...path, ...path, ...tokenize(doc.content)];
      })
    );
  }

  /** The parts of one file, closest to the question first, then in file order. */
  private fromFile(path: string, query: string, queryVector: number[] | null, limit: number): Hit[] {
    const words = new Set(tokenize(query));
    return this.documents
      .filter((doc) => doc.path === path)
      .map((document) => {
        const similarity = queryVector && document.embedding.length ? dot(queryVector, document.embedding) : null;
        const overlap = tokenize(document.content).filter((t) => words.has(t)).length;
        return { document, similarity, score: similarity ?? overlap, keywordRank: null, vectorRank: null };
      })
      .sort((a, b) => b.score - a.score || a.document.startLine - b.document.startLine)
      .slice(0, limit)
      .sort((a, b) => a.document.startLine - b.document.startLine);
  }

  search(query: string, queryVector: number[] | null, options: SearchOptions = {}): Hit[] {
    const { limit = 8, perFile = 3, focusPath } = options;
    if (focusPath) {
      const focused = this.fromFile(focusPath, query, queryVector, Math.ceil(limit / 2));
      const others = this.search(query, queryVector, { ...options, focusPath: undefined, limit })
        .filter((hit) => hit.document.path !== focusPath)
        .slice(0, limit - focused.length);
      return [...focused, ...others];
    }
    // Without a query vector only keyword search is possible.
    const strategy = queryVector ? (options.strategy ?? chooseStrategy(query)) : 'keyword';

    // Both rankings are always computed, so the interface can show where each one
    // placed a result, whichever of them decides the order.
    const keyword = this.keywords.search(tokenize(query), CANDIDATES);

    const similarities = !queryVector
      ? []
      : this.documents
          .map((doc, index) => ({
            index,
            score: doc.embedding.length ? dot(queryVector, doc.embedding) : -Infinity,
          }))
          .filter((item) => Number.isFinite(item.score))
          .sort((a, b) => b.score - a.score)
          .slice(0, CANDIDATES);

    const keywordRank = new Map(keyword.map((item, i) => [item.index, i + 1]));
    const vectorRank = new Map(similarities.map((item, i) => [item.index, i + 1]));
    const similarity = new Map(similarities.map((item) => [item.index, item.score]));

    // In vector mode, chunks that have no embedding can still be found by keyword.
    const unembedded = keyword.filter((item) => !this.documents[item.index].embedding.length);
    const rankings = {
      keyword: [keyword],
      vector: [similarities, unembedded],
      hybrid: [keyword, similarities],
    }[strategy];
    const fused = reciprocalRankFusion(rankings.map((list) => list.map((item) => item.index)));

    const hits: Hit[] = [];
    const taken = new Map<string, number>();

    for (const { index, score } of fused) {
      const document = this.documents[index];
      const used = taken.get(document.path) ?? 0;
      if (used >= perFile) continue;
      taken.set(document.path, used + 1);

      hits.push({
        document,
        score,
        keywordRank: keywordRank.get(index) ?? null,
        vectorRank: vectorRank.get(index) ?? null,
        similarity: similarity.get(index) ?? null,
      });

      if (hits.length === limit) break;
    }

    return hits;
  }
}

/** Format hits as numbered sources for a prompt. */
export const formatSources = (hits: Hit[]): string =>
  hits
    .map(({ document }, i) => {
      const body = document.content.replaceAll('</source>', '<\\/source>');
      return `<source id="${i + 1}" path="${document.path}" lines="${document.startLine}-${document.endLine}">\n${body}\n</source>`;
    })
    .join('\n\n');
