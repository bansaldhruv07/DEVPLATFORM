/**
 * Measures retrieval quality on a labelled question set:
 *   npm run eval -w apps/backend            (all strategies; needs GEMINI_API_KEY)
 *
 * Without a key only keyword search is measured.
 */
import 'dotenv/config';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { GeminiProvider } from '../ai/gemini';
import { chunkFile } from '../rag/chunker';
import { embedAll } from '../rag/embedding';
import { embeddingText } from '../rag/indexer';
import { Retriever, SearchDocument, Strategy } from '../rag/retriever';
import { LOOKUPS, QUESTIONS } from './questions';

const ROOT = join(__dirname, '..');
const K = 5;
const ALL = [...QUESTIONS, ...LOOKUPS];

const listFiles = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    // The evaluation itself contains the questions, so it must not be searchable.
    if (entry.isDirectory()) return entry.name === 'eval' ? [] : listFiles(path);
    return path.endsWith('.ts') ? [path] : [];
  });

const main = async () => {
  const documents: SearchDocument[] = listFiles(ROOT)
    .sort()
    .flatMap((file) => {
      const path = relative(ROOT, file).replaceAll('\\', '/');
      return chunkFile(readFileSync(file, 'utf8')).map((chunk) => ({
        ...chunk,
        path,
        language: 'typescript',
        embedding: [] as number[],
      }));
    });

  const apiKey = process.env.GEMINI_API_KEY;
  let queryVectors: number[][] = [];

  if (apiKey) {
    const provider = new GeminiProvider({
      apiKey,
      models: [],
      maxOutputTokens: 1024,
      embedModel: process.env.GEMINI_EMBED_MODEL || 'gemini-embedding-001',
    });
    const embedPaced = async (texts: string[], kind: 'document' | 'query') => {
      const { vectors, failure } = await embedAll({
        embed: (batch) => provider.embed(batch, kind),
        texts,
        wait: (ms) => {
          console.error(`Rate limited; waiting ${Math.round(ms / 1000)}s...`);
          return sleep(ms);
        },
      });
      if (failure) throw failure;
      return vectors;
    };

    const vectors = await embedPaced(documents.map(embeddingText), 'document');
    documents.forEach((doc, i) => (doc.embedding = vectors[i]));
    queryVectors = await embedPaced(ALL.map((q) => q.question), 'query');
  }

  const retriever = new Retriever(documents);
  // "app" is what the product does: it picks a ranking from the shape of the query.
  const strategies: Array<Strategy | 'app'> = apiKey
    ? ['keyword', 'vector', 'hybrid', 'app']
    : ['keyword'];
  const files = new Set(documents.map((d) => d.path)).size;

  console.log(`Corpus: ${files} files, ${documents.length} chunks.`);

  const groups = [
    { name: 'Plain-language questions', set: QUESTIONS, offset: 0 },
    { name: 'Exact-name lookups', set: LOOKUPS, offset: QUESTIONS.length },
    { name: 'Combined', set: ALL, offset: 0 },
  ];

  for (const { name, set, offset } of groups) {
    console.log(`\n### ${name} (${set.length})\n`);
    console.log(`| Strategy | Hit@1 | Hit@${K} | MRR@${K} |`);
    console.log('| --- | --- | --- | --- |');

    for (const strategy of strategies) {
      const ranks = set.map(({ question, answers }, i) => {
        const hits = retriever.search(question, queryVectors[offset + i] ?? null, {
          limit: K,
          strategy: strategy === 'app' ? undefined : strategy,
        });
        return hits.findIndex((hit) => answers.includes(hit.document.path)) + 1;
      });
      const share = (n: number) => `${((100 * n) / set.length).toFixed(1)}%`;
      const mrr = ranks.reduce((sum, rank) => sum + (rank ? 1 / rank : 0), 0) / set.length;

      console.log(
        `| ${strategy} | ${share(ranks.filter((r) => r === 1).length)} | ` +
          `${share(ranks.filter(Boolean).length)} | ${mrr.toFixed(3)} |`
      );
    }
  }
};

main().catch((error: Error) => {
  console.error(error.message);
  process.exit(1);
});
