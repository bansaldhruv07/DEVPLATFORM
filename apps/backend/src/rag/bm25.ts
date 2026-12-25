export interface Scored {
  index: number;
  score: number;
}

const K1 = 1.2; // How quickly repeating a term stops adding score.
const B = 0.75; // How strongly long documents are penalised.

/**
 * Okapi BM25 over an inverted index: the standard keyword-ranking function.
 * It rewards rare query terms and discounts long documents.
 */
export class Bm25Index {
  private readonly postings = new Map<string, Array<[doc: number, frequency: number]>>();
  private readonly lengths: number[];
  private readonly averageLength: number;

  constructor(documents: string[][]) {
    this.lengths = documents.map((tokens) => tokens.length);
    this.averageLength = this.lengths.reduce((a, b) => a + b, 0) / (documents.length || 1);

    documents.forEach((tokens, doc) => {
      const frequencies = new Map<string, number>();
      for (const token of tokens) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);

      for (const [token, frequency] of frequencies) {
        const list = this.postings.get(token);
        if (list) list.push([doc, frequency]);
        else this.postings.set(token, [[doc, frequency]]);
      }
    });
  }

  search(query: string[], limit: number): Scored[] {
    const scores = new Map<number, number>();
    const total = this.lengths.length;

    for (const term of new Set(query)) {
      const matches = this.postings.get(term);
      if (!matches) continue;

      const idf = Math.log(1 + (total - matches.length + 0.5) / (matches.length + 0.5));

      for (const [doc, frequency] of matches) {
        const norm = K1 * (1 - B + (B * this.lengths[doc]) / this.averageLength);
        const score = idf * ((frequency * (K1 + 1)) / (frequency + norm));
        scores.set(doc, (scores.get(doc) ?? 0) + score);
      }
    }

    return [...scores]
      .map(([index, score]) => ({ index, score }))
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, limit);
  }
}
