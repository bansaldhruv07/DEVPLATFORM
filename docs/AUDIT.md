# Audit findings

Baseline on the backup commit: `npm run lint` clean, 56/56 tests pass, `npm run build` succeeds,
`npm audit --omit=dev` reports 6 advisories (4 moderate, 2 high).

| ID | Finding | Where | Phase | Status |
| --- | --- | --- | --- | --- |
| A1 | Job errors are swallowed, so BullMQ never retries | `rag/indexer.ts`, `queue/indexQueue.ts` | 1 | fixed |
| A2 | Production can start without Redis; limiter fails open | `index.ts`, `services/cache.ts` | 1 | fixed |
| A3 | Local `.env` holds production values | `apps/backend/.env` | 1 | guarded in code; file left for the owner to edit |
| A4 | Refresh sessions slide forever; no reuse detection | `routes/auth.ts` | 1 | fixed |
| A5 | No minimum JWT secret length; no issuer or audience | `config/env.ts`, `services/tokens.ts` | 1 | fixed |
| A6 | Proxy hop count unverified for IP rate limits | `app.ts`, `middleware/rateLimit.ts` | 8 (needs a deployment) | open |
| A7 | Dependency advisories | `package-lock.json` | 1 | 3 of 6 fixed; 3 moderate need BullMQ 6 |
| A8 | Request logs kept query strings, including the GitHub sign-in code | `middleware/requestLogger.ts`, `errorHandler.ts` | 1 | fixed: path only |
| A9 | Password limit counted characters; bcrypt reads 72 bytes | `routes/auth.ts`, `routes/account.ts` | 1 | fixed |
| A10 | No password reset or email confirmation | `routes/auth.ts` | 1 | built and tested; real delivery needs a Resend key and domain |
| B1 | Invite codes never expire; every member can edit everything | `models/Board.ts`, `routes/boards.ts` | 2 | fixed |
| B2 | No account deletion or password change | `routes/auth.ts` | 2 | fixed |
| B3 | Review findings stored as untyped `Mixed` | `models/Review.ts` | 2 | fixed |
| B4 | One legacy task uses string ids and is invisible | database | 2 | migration written and dry-run; not applied, needs approval |
| B5 | Lists stopped at 20 to 50 records; job totals counted only the newest 50 | list routes | 2 | fixed: cursor paging |
| B6 | Simultaneous index requests failed or started several jobs | `routes/indexes.ts`, `routes/jobs.ts` | 2 | fixed |
| B7 | A private repository index stayed readable after access was lost | `routes/indexes.ts`, `analyses.ts`, `assist.ts` | 2 | fixed, tested with fake GitHub |
| B8 | Some queries had no index; some errors had no code | models, `errorHandler.ts` | 2 | fixed |
| C1 | No settings page, repository browser or activity feed | frontend | 3, 4, 7 | fixed: settings (phase 3), repository browser (phase 4), activity feed (phase 7) |
| C2 | No browser tests in the repository | — | 3 | fixed: `npm run e2e` |
| D1 | No GitHub sign-in or private repositories | — | 4 (needs OAuth credentials) | implemented and tested with a fake GitHub; live use needs OAuth credentials |
| D2 | No file, branch or commit browsing | — | 4 | fixed |
| E1 | Re-indexing downloads everything again | `rag/indexer.ts` | 5 | fixed |
| E2 | No documentation generation or issue analysis | — | 5 | fixed |
| F1 | Worker runs inside the API process | `index.ts` | 6 | fixed: `worker.ts`, with `RUN_WORKER=false` on the API |
| F2 | No job history, logs, durations or notifications | — | 6 | fixed |

Not verified: the live deployment setup, behaviour behind Vercel and Render proxies, browsers other than
Edge, screen readers, and large repositories.
