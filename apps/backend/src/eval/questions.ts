/**
 * A labelled question set over this backend's own source. Each question lists the
 * file(s) that answer it. Most are phrased without the code's identifiers, because
 * that is how people ask when they do not know the codebase yet.
 */
export const QUESTIONS: Array<{ question: string; answers: string[] }> = [
  { question: 'How are passwords hashed before they are saved?', answers: ['models/User.ts'] },
  { question: 'What happens to existing sessions when someone logs out?', answers: ['routes/auth.ts'] },
  { question: 'How is the same response time kept for unknown accounts?', answers: ['routes/auth.ts'] },
  { question: 'Where are bearer tokens checked on incoming requests?', answers: ['middleware/auth.ts'] },
  { question: 'Which signing algorithm do the JSON web tokens use?', answers: ['services/tokens.ts'] },
  { question: 'How does the app stop a client from sending too many requests?', answers: ['middleware/rateLimit.ts'] },
  { question: 'What keeps strangers from reading another team’s board?', answers: ['services/boards.ts'] },
  { question: 'What happens when there is no room left between two cards?', answers: ['services/boards.ts'] },
  { question: 'How does a client learn who else is viewing the board right now?', answers: ['realtime/socket.ts'] },
  { question: 'How is source code split into pieces before indexing?', answers: ['rag/chunker.ts'] },
  { question: 'Which files are left out of the code index?', answers: ['rag/files.ts'] },
  { question: 'How are camelCase names broken into searchable words?', answers: ['rag/tokenize.ts'] },
  { question: 'Where is the keyword relevance scoring formula implemented?', answers: ['rag/bm25.ts'] },
  { question: 'How are two differently scored result lists combined into one?', answers: ['rag/fusion.ts', 'rag/retriever.ts'] },
  { question: 'What is done when the embedding quota runs out during indexing?', answers: ['rag/indexer.ts'] },
  { question: 'How are recently searched repositories kept in memory?', answers: ['rag/store.ts'] },
  { question: 'What happens if the chosen language model is overloaded?', answers: ['ai/gemini.ts'] },
  { question: 'How is each person limited to a number of AI actions per day?', answers: ['ai/usage.ts'] },
  { question: 'How do the instructions defend against prompt injection from repository text?', answers: ['ai/prompts.ts'] },
  { question: 'What stops the reviewer from reporting lines that do not exist?', answers: ['review/reviewer.ts'] },
  { question: 'How are line numbers worked out from a patch?', answers: ['review/diff.ts'] },
  { question: 'How are private repositories refused?', answers: ['services/github.ts'] },
  { question: 'How is a repository’s grade calculated?', answers: ['services/healthScore.ts'] },
  { question: 'How does the server notice that the browser closed a streaming response?', answers: ['lib/sse.ts'] },
  { question: 'What does the client receive when an unexpected bug is thrown?', answers: ['middleware/errorHandler.ts'] },
  { question: 'Where do jobs run when Redis is not available?', answers: ['queue/indexQueue.ts'] },
  { question: 'How do demo accounts clean themselves up?', answers: ['services/demo.ts', 'models/User.ts'] },
  { question: 'How is the 95th percentile latency computed?', answers: ['services/stats.ts', 'routes/insights.ts'] },
  { question: 'Which environment variables are required to start the server?', answers: ['config/env.ts'] },
  { question: 'How does the planner avoid suggesting files that are not real?', answers: ['routes/assist.ts'] },
];

/**
 * Lookups by exact name, as typed by someone who has seen an identifier in a stack
 * trace or a call site. The answer is the file that defines it. This set was added
 * after the first set had been measured, so it is reported separately.
 */
export const LOOKUPS: typeof QUESTIONS = [
  { question: 'rebalanceColumn', answers: ['services/boards.ts'] },
  { question: 'requireBoard', answers: ['services/boards.ts'] },
  { question: 'embedAll', answers: ['rag/embedding.ts'] },
  { question: 'embeddingHash', answers: ['rag/embedding.ts'] },
  { question: 'shouldFallBack', answers: ['ai/gemini.ts'] },
  { question: 'reciprocalRankFusion', answers: ['rag/fusion.ts'] },
  { question: 'parsePullUrl', answers: ['services/github.ts'] },
  { question: 'groundFindings', answers: ['review/reviewer.ts'] },
  { question: 'streamEvents', answers: ['lib/sse.ts'] },
  { question: 'createInlineQueue', answers: ['queue/indexQueue.ts'] },
  { question: 'dailySeries', answers: ['services/stats.ts'] },
  { question: 'consumeQuota', answers: ['ai/usage.ts'] },
  { question: 'formatSources', answers: ['rag/retriever.ts'] },
  { question: 'filePriority', answers: ['rag/files.ts'] },
  { question: 'AI_DEMO_GLOBAL_LIMIT', answers: ['config/env.ts', 'ai/usage.ts'] },
  { question: 'dp_refresh', answers: ['routes/auth.ts'] },
  { question: 'X-Request-Id', answers: ['middleware/requestLogger.ts', 'app.ts'] },
  { question: 'tokenVersion', answers: ['models/User.ts', 'routes/auth.ts'] },
  { question: 'createDemoUser', answers: ['services/demo.ts'] },
  { question: 'verdictFor', answers: ['review/reviewer.ts'] },
];
