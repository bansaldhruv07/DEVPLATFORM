import type { Scored } from './bm25';

/**
 * Reciprocal Rank Fusion merges several ranked lists using only positions.
 * BM25 scores and cosine similarities are on unrelated scales, so adding them
 * directly would need constant re-tuning; ranks are always comparable.
 */
export const reciprocalRankFusion = (rankings: number[][], k = 60): Scored[] => {
  const scores = new Map<number, number>();

  for (const ranking of rankings) {
    ranking.forEach((index, position) => {
      scores.set(index, (scores.get(index) ?? 0) + 1 / (k + position + 1));
    });
  }

  return [...scores]
    .map(([index, score]) => ({ index, score }))
    .sort((a, b) => b.score - a.score || a.index - b.index);
};
