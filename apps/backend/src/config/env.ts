import { z } from 'zod';

const flag = z
  .enum(['true', 'false'])
  .default('false')
  .transform((value) => value === 'true');

const count = (fallback: number) => z.coerce.number().int().positive().default(fallback);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: count(5000),
  /** Comma-separated list of browser origins allowed to call the API. */
  CLIENT_URL: z.string().default('http://localhost:3000'),
  /** Number of reverse proxies in front of the app (used to read the client IP). */
  TRUST_PROXY: z.coerce.number().int().min(0).default(1),

  MONGODB_URI: z.string({ error: 'MONGODB_URI is required' }),
  DB_NAME: z.string().optional(),

  REDIS_URL: z.string().optional(),
  REDIS_HOST: z.string().optional(),
  REDIS_PORT: count(6379),
  REDIS_PASSWORD: z.string().optional(),
  /** Run with an in-memory cache and in-process jobs (local development only). */
  DISABLE_REDIS: flag,
  /** Set to false on the API when `npm run worker` runs the jobs instead. */
  RUN_WORKER: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),

  JWT_ACCESS_SECRET: z.string({ error: 'JWT_ACCESS_SECRET is required' }),
  JWT_REFRESH_SECRET: z.string({ error: 'JWT_REFRESH_SECRET is required' }),
  JWT_ACCESS_EXPIRE: z.string().default('15m'),
  JWT_REFRESH_EXPIRE: z.string().default('7d'),
  /** A session ends this long after sign-in, however often it is used. */
  SESSION_MAX_DAYS: count(30),

  GEMINI_API_KEY: z.string().optional(),
  /** Tried in order; the next one is used when a model is overloaded or unavailable. */
  GEMINI_MODELS: z.string().default('gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.5-flash'),
  GEMINI_EMBED_MODEL: z.string().default('gemini-embedding-001'),
  GITHUB_TOKEN: z.string().optional(),
  /** GitHub sign-in is switched on only when these three are all set. */
  /** Turns on `POST /api/v1/webhooks/github`. */
  GITHUB_WEBHOOK_SECRET: z.string().min(16, 'Use at least 16 random characters').optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),
  /** Encrypts GitHub tokens in the database. Changing it disconnects every account. */
  TOKEN_ENCRYPTION_KEY: z.string().min(32, 'must be at least 32 characters').optional(),
  /** Account email (password reset, address confirmation) is on only when both are set. */
  RESEND_API_KEY: z.string().optional(),
  MAIL_FROM: z.string().optional(),

  /** Ceiling on the length of one model answer, reasoning included. */
  AI_MAX_OUTPUT_TOKENS: count(16_384),
  AI_DAILY_LIMIT: count(150),
  AI_DEMO_DAILY_LIMIT: count(30),
  /** Shared ceiling for all demo accounts, so a public demo cannot drain the API key. */
  AI_DEMO_GLOBAL_LIMIT: count(400),

  /** A run still going after this long is failed rather than left to run on. */
  INDEX_TIMEOUT_SECONDS: count(600),
  INDEX_MAX_FILES: count(150),
  INDEX_MAX_CHUNKS: count(400),
  INDEX_MAX_PER_USER: count(8),
});

export type Env = z.infer<typeof schema>;

const MIN_SECRET_LENGTH = 32;

/** Rules for a real deployment. Development and tests are deliberately more relaxed. */
const productionProblems = (env: Env): string[] => {
  const problems: string[] = [];

  for (const name of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET'] as const) {
    if (env[name].length < MIN_SECRET_LENGTH) {
      problems.push(`${name}: must be at least ${MIN_SECRET_LENGTH} characters`);
    }
  }
  if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
    problems.push('JWT_REFRESH_SECRET: must differ from JWT_ACCESS_SECRET');
  }

  for (const origin of env.CLIENT_URL.split(',').map((o) => o.trim()).filter(Boolean)) {
    if (!/^https:\/\//i.test(origin) || /\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(origin)) {
      problems.push('CLIENT_URL: must be a public https address in production');
      break;
    }
  }

  // Limits and jobs kept in one process's memory are not safe for a deployment.
  if (env.DISABLE_REDIS) problems.push('DISABLE_REDIS: only allowed in development');
  else if (!env.REDIS_URL && !env.REDIS_HOST) problems.push('REDIS_URL: required in production');

  return problems;
};

export const loadEnv = (source: Record<string, string | undefined> = process.env): Env => {
  // Treat empty strings as "not set" so that defaults apply to blank .env lines.
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ''));
  const parsed = schema.safeParse(cleaned);

  const problems = parsed.success
    ? [
        ...(parsed.data.NODE_ENV === 'production' ? productionProblems(parsed.data) : []),
        // Half a mail setup would silently leave people unable to reset a password.
        ...(Boolean(parsed.data.RESEND_API_KEY) !== Boolean(parsed.data.MAIL_FROM)
          ? ['RESEND_API_KEY and MAIL_FROM: set both, or neither']
          : []),
      ]
    : parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);

  if (!parsed.success || problems.length) {
    throw new Error(`Invalid environment configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  }

  return parsed.data;
};

export const githubSignInEnabled = (env: Env): boolean =>
  Boolean(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET && env.TOKEN_ENCRYPTION_KEY);

export const allowedOrigins = (env: Env): string[] => {
  const origins = env.CLIENT_URL.split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  if (env.NODE_ENV !== 'production') origins.push('http://localhost:3000');

  return [...new Set(origins)];
};
