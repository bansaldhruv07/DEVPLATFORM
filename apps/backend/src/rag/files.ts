const LANGUAGES: Record<string, string> = {
  ts: 'typescript', tsx: 'tsx', js: 'javascript', jsx: 'jsx', mjs: 'javascript', cjs: 'javascript',
  py: 'python', java: 'java', kt: 'kotlin', go: 'go', rs: 'rust', rb: 'ruby', php: 'php',
  c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', cc: 'cpp', cs: 'csharp', swift: 'swift', scala: 'scala',
  dart: 'dart', lua: 'lua', sh: 'bash', sql: 'sql', graphql: 'graphql', proto: 'protobuf',
  vue: 'markup', svelte: 'markup', html: 'markup', css: 'css', scss: 'scss',
  md: 'markdown', mdx: 'markdown', json: 'json', yml: 'yaml', yaml: 'yaml', toml: 'toml',
  prisma: 'prisma',
};

const SKIPPED_DIRECTORIES = new Set([
  'node_modules', 'dist', 'build', 'out', '.next', '.git', 'vendor', 'coverage', 'target',
  '__pycache__', '.venv', 'venv', '.turbo', '.cache', 'third_party', '__snapshots__',
]);

const SKIPPED_FILES =
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|composer\.lock|Cargo\.lock|poetry\.lock)$|\.(min\.js|min\.css|map|snap)$|\.d\.ts$|(^|\/)\.env/i;

/** Files whose whole purpose is to hold credentials. */
const SECRET_FILES =
  /(^|\/)([\w.-]*credentials?[\w.-]*\.(json|ya?ml|toml)|[\w.-]*secrets?\.(json|ya?ml|toml)|[\w.-]*service[-_]?account[\w.-]*\.json|id_(rsa|dsa|ecdsa|ed25519)[\w.-]*|\.npmrc|\.pypirc|\.netrc|[\w.-]+\.(pem|key|p12|pfx|keystore))$/i;

export const MAX_FILE_BYTES = 100_000;
const MAX_DATA_FILE_BYTES = 20_000;

export const languageOf = (path: string): string | null => {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  if (name === 'dockerfile') return 'docker';
  return LANGUAGES[name.slice(name.lastIndexOf('.') + 1)] ?? null;
};

/** Should this file be part of a code index? Excludes dependencies, builds, locks and secrets. */
export const isIndexable = (path: string, size = 0): boolean => {
  if (path.split('/').some((part) => SKIPPED_DIRECTORIES.has(part))) return false;
  if (SKIPPED_FILES.test(path) || SECRET_FILES.test(path)) return false;

  const language = languageOf(path);
  if (!language) return false;

  const limit = language === 'json' || language === 'yaml' ? MAX_DATA_FILE_BYTES : MAX_FILE_BYTES;
  return size <= limit;
};

/**
 * Lower is more important. When a repository is larger than the indexing budget,
 * application source should win over tests, examples and fixtures.
 */
export const filePriority = (path: string): number => {
  const lower = path.toLowerCase();
  const depth = path.split('/').length;

  if (/^(readme\.md|package\.json|pyproject\.toml|go\.mod|cargo\.toml)$/.test(lower)) return 0;

  let score = 10 + depth;
  if (/(^|\/)(src|lib|app|apps|packages|server|core|internal|pkg|cmd)\//.test(lower)) score -= 6;
  if (/(^|\/)(tests?|__tests__|spec|e2e|fixtures?|mocks?)\/|\.(test|spec)\./.test(lower)) score += 20;
  if (/(^|\/)(examples?|docs?|demos?|benchmarks?|scripts)\//.test(lower)) score += 15;
  if (/\.(json|ya?ml|toml|css|scss|md|mdx|html)$/.test(lower)) score += 8;
  return score;
};
