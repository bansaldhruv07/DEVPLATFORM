# DevPlatform

**Ask a codebase a question and get an answer cited to the line.** DevPlatform indexes a public GitHub
repository, answers questions about it, reviews pull requests with AI, and turns the results into work on a
real-time team board.

![Asking a question about a repository, with the cited source code beside the answer](docs/screenshots/ask.png)

## What it does

| Feature | How it works |
| --- | --- |
| **Ask codebase** | Retrieval-augmented answers over a repository. Streams as it is written. Each citation opens the exact lines, linked to the indexed commit. A "retrieval trace" shows why each source was chosen. |
| **PR review** | Takes a pull request link or a diff and returns structured findings ranked by severity, drawn on the diff. Findings that point at a line the diff does not contain are discarded. |
| **AI planner** | Turns a goal into tasks with acceptance criteria and estimates, grounded in an indexed repository. Only retrieved file paths are kept. |
| **Jobs and notifications** | Every indexing run with its attempts, duration and log, a retry for failures, and live notifications. |
| **Overview** | A feed of what happened, job totals, recent analyses and the latest commits of connected repositories. |
| **Board** | Drag with mouse, touch or keyboard. Live updates, presence, invite links and membership-based access. |
| **Repo health** | A transparent score out of 100 from GitHub data, commit activity, languages and an optional AI assessment. |
| **Explain and debug** | Streamed explanations and fixes for pasted code. |
| **Insights** | Requests, tokens, median and 95th percentile latency, error rate, and delivery metrics. |

A one-click demo account (with sample data, deleted after 24 hours) lets visitors try it without signing up.

## Retrieval quality

Measured with `npm run eval` on this project's own backend (54 files, 96 chunks) using 50 labelled queries:
30 plain-language questions and 20 exact-name lookups. Model: `gemini-embedding-001`, 768 dimensions.

| Strategy | Hit@1 | Hit@5 | MRR@5 |
| --- | --- | --- | --- |
| Keyword only (BM25) | 68.0% | 96.0% | 0.782 |
| Vector only | 86.0% | 98.0% | 0.909 |
| Equal-weight hybrid (RRF) | 84.0% | 98.0% | 0.902 |
| **What the app does** (route by query shape) | **86.0%** | **98.0%** | **0.917** |

Equal-weight fusion did **not** beat vector search on plain-language questions (83.3% against 86.7% Hit@1),
so the app orders those by vector similarity and fuses only short identifier lookups.

Limits of this measurement: the corpus is small, the author of the code also wrote the questions, and the
routing rule was chosen on the same set it is reported on. Treat the figures as directional.

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>Next.js and React] -->|auth, same origin| N[Next.js rewrite]
  N --> A
  B -->|REST and SSE with bearer token| A[Express API]
  B <-->|Socket.IO| A
  A --> M[(MongoDB)]
  A --> R[(Redis<br/>cache, limits, BullMQ)]
  R -->|jobs| W[Index worker]
  W -->|progress| A
  W --> M
  A --> G[GitHub API]
  W --> G
  A --> L[Gemini API]
  W --> L
```

**Indexing:** fetch the file tree at one commit → filter and prioritise files → split at code boundaries with
line numbers → embed (paced to the rate limit, reusing vectors for unchanged code) → store.

**Answering:** embed the query → rank chunks → send the top eight as numbered sources → stream the answer →
turn `[n]` into links to those sources.

## Engineering notes

- **Sessions:** 15-minute access tokens held in memory; a `HttpOnly`, `SameSite=Lax` refresh cookie, first-party
  through a Next.js rewrite. Refresh tokens rotate on every use, a reused one ends the session, and each session
  has a hard 30-day limit. Users can sign out one device or all of them.
- **Jobs:** temporary failures are retried with growing delays; permanent ones (not found, no source files) are
  not. The worker runs inside the API or as its own process, which sends live progress back through Redis.
- **Production guard:** the API refuses to start without Redis, with short or identical JWT secrets, or with a
  non-https `CLIENT_URL`. `/health` reports liveness and `/ready` includes Redis.
- **Authorisation:** every board, task, index and review query is scoped to the signed-in user. Strangers get `404`.
- **Input:** strict Zod schemas; unknown fields are rejected.
- **Abuse:** rate limits, daily AI quotas, a shared ceiling for demo accounts, an exact CORS allow-list.
  Private repositories are refused even though the server's token might read them.
- **Prompt injection:** repository text and diffs are delimited and declared untrusted; model output never
  triggers an action without a person confirming it; Markdown is rendered without raw HTML or images.
- **Failure:** model fallback chain with timeouts; keyword search if embeddings fail; partial indexes resume;
  a dead Redis fails fast (and development falls back to memory).

## Run it locally

You need Node 22 or newer and MongoDB. Redis is optional in development.

```bash
npm install
cp apps/backend/.env.example apps/backend/.env      # fill in the secrets and GEMINI_API_KEY
cp apps/frontend/.env.example apps/frontend/.env

npm run dev:backend     # http://localhost:5000
npm run dev:frontend    # http://localhost:3000   (second terminal)
```

To run indexing in its own process (needs Redis): set `RUN_WORKER=false` for the API, then
`npm run worker -w apps/backend`.

With Docker instead: put `GEMINI_API_KEY` in a root `.env`, then `docker compose up --build`.

| Command | Purpose |
| --- | --- |
| `npm run lint` | Type-check both apps and run ESLint |
| `npm test` | Unit, API and socket tests (needs MongoDB; uses `*_test` databases and drops them) |
| `npm run build` | Production builds |
| `npm run eval` | Retrieval evaluation (needs `GEMINI_API_KEY`) |

Set `TEST_REDIS_URL` to also run the Redis queue and relay tests.

## Deploy

1. **MongoDB Atlas:** create a cluster and a database user, allow network access, copy the connection string.
2. **Render:** New → Blueprint → this repository. [render.yaml](render.yaml) creates the API and its queue.
   Enter `MONGODB_URI`, `GEMINI_API_KEY`, `GITHUB_TOKEN` and `CLIENT_URL` when asked.
3. **Vercel:** import the repository with root directory `apps/frontend`, and set
   `NEXT_PUBLIC_API_URL` to the Render URL.
4. Set `CLIENT_URL` on Render to the exact Vercel production URL, then redeploy.

## Known limitations

- Vector search runs in the API process. Beyond roughly ten thousand chunks it should move to a vector index.
- Indexes are capped at 150 files and 400 chunks. Private repositories need the person's own GitHub connection,
  which has not yet been tested against GitHub.
- Gemini's free tier limits embeddings to 100 per minute, so large repositories take a few minutes.
- Socket.IO presence assumes a single API instance; scaling out needs the Redis adapter.
