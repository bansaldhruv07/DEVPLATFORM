# Architecture

npm workspace monorepo. `apps/backend` is an Express 5 API written in TypeScript. `apps/frontend` is a
Next.js 16 and React 19 web app.

## Runtime pieces

```mermaid
flowchart LR
  B[Browser] -->|auth routes, same origin| N[Next.js server]
  N --> A
  B -->|REST and SSE, bearer token| A[Express API]
  B <-->|Socket.IO| A
  A --> M[(MongoDB)]
  A --> R[(Redis: cache, limits, queue)]
  R -->|jobs| W[Index worker<br/>in the API or its own process]
  W -->|progress, via Redis| A
  W --> M
  A --> G[GitHub API]
  A --> L[Gemini API]
```

## Backend layout (`apps/backend/src`)

| Folder | Responsibility |
| --- | --- |
| `index.ts`, `worker.ts`, `bootstrap.ts`, `app.ts`, `deps.ts` | API and worker start-up, Express assembly, injected services |
| `config/` | Environment validation, database, Redis, logger |
| `middleware/` | Authentication, rate limits, request log, error handler |
| `routes/` | HTTP endpoints, one file per area |
| `services/` | Cache, tokens, GitHub client, board rules, health score, statistics |
| `rag/` | File filter, chunker, tokenizer, BM25, vectors, rank fusion, retriever, indexer |
| `ai/` | Provider interface, Gemini provider, quotas and usage, prompts |
| `review/` | Diff parser and finding validation |
| `queue/`, `realtime/` | Background jobs and Socket.IO |
| `routes/search.ts` | Search by name across everything the caller can reach |
| `models/` | Mongoose schemas |

Routes receive their services through `deps.ts`, so tests replace GitHub, the model and Redis with fakes.

## HTTP API (`/api/v1`)

| Area | Routes |
| --- | --- |
| Auth | `POST /auth/register`, `/auth/login`, `/auth/demo`, `/auth/refresh`, `/auth/logout` |
| Boards and tasks | `GET, POST /boards`; `POST /boards/join`; `GET /boards/:id`; `POST /boards/:id/tasks[/bulk]`; `PATCH, DELETE /tasks/:id` |
| Indexes | `GET, POST /indexes`; `GET, DELETE /indexes/:id`; `POST /indexes/:id/ask` (SSE) |
| Reviews | `GET, POST /reviews`; `GET, DELETE /reviews/:id` |
| AI tools | `POST /code/explain`, `/code/debug` (SSE); `POST /planner` |
| Repository health | `POST /repos/health`; `POST /repos/summary` (SSE) |
| Jobs and notifications | `GET /jobs`, `/jobs/:id`; `POST /jobs/:id/retry`, `/jobs/:id/cancel`; `GET /notifications`; `POST /notifications/read` |
| Insights | `GET /insights` |

Also under `/auth`: `GET /sessions`, `DELETE /sessions/:id` and `POST /logout-all`.
`GET /health` (liveness) and `GET /ready` (database and cache) are outside the API prefix.

Socket events: the client sends `board:join`, `board:leave` and `task:dragging`. The server sends
`board:presence`, `task:upsert`, `task:removed`, `task:dragging`, `index:progress`, `job:update` and
`notification`.

## Data model

| Collection | Holds | Notes |
| --- | --- | --- |
| `users` | Account and password hash | `tokenVersion` revokes all sessions; demo accounts expire by TTL |
| `sessions` | One per signed-in device | Stores token hashes; rotates on each refresh; absolute expiry |
| `boards` | Name, owner, members, roles, invite | Membership is part of every query |
| `repositories` | Connected repositories and last synced commit | Unique per user |
| `tasks` | Title, status, priority, order | Fractional `order`, so a move writes one document |
| `repoindexes` | Repository, commit, status, progress | Unique per user and repository |
| `chunks` | Code, line range, embedding, hash | Vectors reused by content hash |
| `reviews` | Findings and parsed diff | Validated before saving |
| `analyses` | Generated documents and issue analyses | Deleted with their index |
| `jobruns` | Status, attempts, duration and log of each indexing run | Deleted after 30 days |
| `notifications` | Messages for one person, read or unread | Deleted after 30 days |
| `aiusages` | Tokens, latency, outcome | Deleted after 90 days |

## Key flows

**Indexing:** check access → queue a job → read the tree at one commit → filter and prioritise files → keep
the pieces of files whose Git blob hash is unchanged, download and split the rest → embed only new text,
within the rate limit → store → push progress by socket.

**Background work:** the API records a job and queues it. Whichever process runs the worker logs each attempt
to that record. A separate worker publishes its live events to Redis, and the API, which holds the sockets,
delivers them. Without Redis, jobs run inside the API.

An indexing job can be cancelled, and fails if it runs longer than `INDEX_TIMEOUT_SECONDS`. Both are checked
between steps, not by killing the worker. Document generation, reviews and answers are not queued: the person is
waiting for them, so they are ordinary requests (most of them streamed) with their own AI timeout.

**Analyses:** documents gather the manifest and the results of several searches; issue analysis retrieves
twelve parts and drops any file the model names that was not among them.

**Asking:** check ownership and quota → embed the question → rank chunks → send the top eight as numbered
sources → stream sources, then the answer → the interface turns `[n]` into links to those lines.

## GitHub access

Public repositories are read with the server's token. A person who connects GitHub is served with their own
token, stored encrypted (AES-256-GCM), which also reaches their private repositories. The server's token never
serves a private repository: visibility is rechecked (at most a minute old) before any file is returned, and
cached responses are kept separate per token.

## Configuration

Variables are validated in `config/env.ts`; see `apps/backend/.env.example` and
`apps/frontend/.env.example`. `NEXT_PUBLIC_API_URL` is compiled into the web app.

## Known limits

Search indexes cover the default branch, up to 150 files and 400 chunks. Vectors are ranked in
the API process. Presence assumes one API instance. Open issues are tracked in [AUDIT.md](AUDIT.md).
