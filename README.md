# DevPlatform

**Ask a codebase a question and get an answer cited to the line.**

DevPlatform is a full-stack web app for developers and small teams. It indexes a GitHub repository, answers
questions about the code, reviews pull requests with AI, and turns the results into tasks on a real-time team
board.

![Asking a question about a repository, with the cited source code beside the answer](docs/screenshots/ask.png)

> **Status:** feature complete with [known limitations](#known-limitations). There is no public live demo at the
> moment; you can [run it locally](#run-it-locally).

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [How answers are built](#how-answers-are-built)
- [Retrieval quality](#retrieval-quality)
- [Engineering highlights](#engineering-highlights)
- [Project structure](#project-structure)
- [Run it locally](#run-it-locally)
- [Testing](#testing)
- [Deployment](#deployment)
- [Known limitations](#known-limitations)
- [Documentation](#documentation)

## Features

### Understand code

| Feature | What you get |
| --- | --- |
| **Ask codebase** | Answers about a repository, streamed as they are written. Each citation opens the exact lines, linked to the indexed commit. A "retrieval trace" shows why each source was chosen. |
| **Ask about a file** | Open a file and ask about it directly. |
| **Saved conversations** | Questions and answers are kept for each repository. |
| **Analyses** | Generates architecture, README and API documents from a repository, and investigates a GitHub issue against its code. |
| **Repositories** | Browse the file tree, files, README, branches, commits and pull requests. Shows when an index is out of date. |
| **Explain and debug** | Streamed explanations and fixes for pasted code. |
| **Repo health** | A score out of 100 worked out from GitHub data, with commit activity, languages and an optional AI assessment. |

### Review and plan

| Feature | What you get |
| --- | --- |
| **PR review** | Give it a pull request link or a diff and get findings ranked by severity, drawn on the diff. Findings that point at a line the diff does not contain are discarded. |
| **AI planner** | Turns a goal into tasks with acceptance criteria and estimates, based on an indexed repository. Only file paths that were actually retrieved are kept. |

### Work as a team

| Feature | What you get |
| --- | --- |
| **Projects** | A board with a description, members, linked repositories and an activity feed. |
| **Real-time board** | Drag cards with mouse, touch or keyboard. Live updates and presence. Due dates, search, filters and sorting. |
| **Roles and invites** | Owner, editor and viewer roles. Invite links expire and can be revoked. |
| **Overview** | What happened recently, tasks assigned to you, job totals, recent analyses and the latest commits. |
| **Search** | Projects, tasks, repositories, conversations, analyses and reviews, from the command palette (`Ctrl`/`⌘` `K`) or its own page. |
| **Notifications** | Live, and you can turn them off by kind. |

### Operate and stay safe

| Feature | What you get |
| --- | --- |
| **Jobs** | Every indexing run with its status, attempts, duration and log. Cancel or retry a run. |
| **Insights** | AI requests, tokens, median and 95th percentile latency, error rate and delivery metrics. |
| **Accounts** | See and end signed-in sessions per device, change your password, or delete your account and data. |
| **Demo account** | One click, with sample data, deleted after 24 hours. |

Light and dark themes and keyboard shortcuts are built in.

**Built, but not yet tried against the real service:** GitHub sign-in with private repositories, GitHub webhooks,
and password reset and confirmation emails. Each needs credentials to switch on
([details](docs/DEPLOYMENT.md)).

## Screenshots

These show the main screens. The sidebar has gained Projects, Repositories, Analyses, Jobs and Settings since
they were taken.

| Landing page | Real-time board |
| --- | --- |
| ![Landing page](docs/screenshots/landing.png) | ![Team board with four columns](docs/screenshots/board.png) |

| PR review | AI planner |
| --- | --- |
| ![Pull request review with findings on the diff](docs/screenshots/review.png) | ![Planner turning a goal into tasks](docs/screenshots/planner.png) |

## Tech stack

| Part | Technology |
| --- | --- |
| Web app | Next.js 16, React 19, TypeScript, Tailwind CSS 4, Zustand, Framer Motion, dnd-kit |
| API | Node.js 22, Express 5, TypeScript, Zod |
| Data | MongoDB with Mongoose |
| Queue and cache | Redis, BullMQ |
| Real time | Socket.IO, Server-Sent Events |
| AI | Google Gemini (text and embeddings) |
| Testing | `node:test`, Playwright |
| Tooling | npm workspaces, GitHub Actions, Docker Compose |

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

The index worker runs inside the API by default, or as its own process.

## How answers are built

**Indexing a repository**

1. Read the file tree at one commit, then filter and prioritise the files.
2. Split them at code boundaries, keeping line numbers, and mask anything that looks like a secret.
3. Create embeddings within the model's rate limit, reusing them for code that has not changed.
4. Store the pieces and push progress to the browser.

**Answering a question**

1. Embed the question and rank the pieces of code against it.
2. Send the top eight to the model as numbered sources.
3. Stream the answer, and turn each `[n]` into a link to those lines.

## Retrieval quality

Measured with `npm run eval` on this project's own backend (79 files, 156 chunks) using 50 labelled queries:
30 plain-language questions and 20 exact-name lookups. Model: `gemini-embedding-001`, 768 dimensions.
Last run 26 December 2026.

| Strategy | Hit@1 | Hit@5 | MRR@5 |
| --- | --- | --- | --- |
| Keyword only (BM25) | 60.0% | 88.0% | 0.711 |
| Vector only | 78.0% | 96.0% | 0.851 |
| Equal-weight hybrid (RRF) | 72.0% | 96.0% | 0.817 |
| **What the app does** (route by query shape) | **80.0%** | **98.0%** | **0.865** |

Equal-weight fusion did **not** beat vector search on plain-language questions (60.0% against 73.3% Hit@1), so
the app orders those by vector similarity and combines both methods only for short identifier lookups, where
combining did best (90.0% against 85.0%).

An earlier run on a smaller version of the backend (54 files, 96 chunks) scored 86% Hit@1. The same questions
score lower now that more files compete for each answer.

**Read these figures as directional.** The corpus is small, the questions were written alongside the code they
test, and the routing rule was chosen using them.

## Engineering highlights

**Security**

- 15-minute access tokens held in memory, with an `HttpOnly`, `SameSite=Lax` refresh cookie.
- Refresh tokens rotate on every use. Reusing an old one ends the session, and every session ends after 30 days.
- Every query is scoped to the signed-in user. Strangers get `404`.
- Strict Zod schemas reject unknown fields.
- Rate limits, daily AI quotas, a shared limit for demo accounts and an exact CORS allow-list.
- Repository text and diffs are marked as untrusted in prompts. Model output never acts without a person
  confirming it, and Markdown is rendered without raw HTML or images.
- Private repository access is checked again before answering from an index.

**Reliability**

- Temporary job failures are retried with growing delays; permanent ones are not.
- Jobs can be cancelled and have an overall time limit.
- AI calls have timeouts and a fallback chain of models. Search falls back to keywords if embeddings fail.
- In production the API refuses to start without Redis, with weak JWT secrets or with a non-https web address.
- `/health` reports that the API is alive, and `/ready` also checks Redis.

## Project structure

```
apps/
  backend/          Express API and worker
    src/
      routes/       HTTP endpoints
      services/     Business rules, GitHub, sessions, email
      rag/          Chunking, embeddings, search and indexing
      ai/           Model provider, prompts, quotas
      review/       Diff parsing and finding checks
      queue/        Background jobs
      realtime/     Socket.IO
      models/       Database schemas
    test/           Unit, API and socket tests
  frontend/         Next.js web app
    src/
      app/          Pages
      components/   Interface parts
      lib/, store/  API client, hooks and state
e2e/                Browser checks
docs/               Detailed documentation
```

## Run it locally

You need **Node.js 22 or newer** and **MongoDB**. Redis is optional in development. AI features need a
[Google AI Studio](https://aistudio.google.com/) API key.

```bash
git clone https://github.com/bansaldhruv07/DEVPLATFORM.git
cd DEVPLATFORM
npm install

cp apps/backend/.env.example apps/backend/.env      # fill in the secrets and GEMINI_API_KEY
cp apps/frontend/.env.example apps/frontend/.env

npm run dev:backend     # http://localhost:5000
npm run dev:frontend    # http://localhost:3000   (second terminal)
```

Open <http://localhost:3000> and choose the demo to try it without creating an account.

**Separate worker (needs Redis):** set `RUN_WORKER=false` for the API, then run
`npm run worker -w apps/backend`.

**With Docker:** put `GEMINI_API_KEY` in a `.env` file in the root, then run `docker compose up --build`. The
container setup has not been tested yet.

All settings are listed in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#environment-variables).

## Testing

| Command | Purpose |
| --- | --- |
| `npm run lint` | Type-check both apps and run ESLint |
| `npm test` | Unit, API and socket tests (needs MongoDB; uses `*_test` databases and drops them) |
| `npm run build` | Production builds |
| `npm run e2e` | Browser checks against the running app |
| `npm run eval` | Retrieval evaluation (needs `GEMINI_API_KEY`) |

Last full run, December 2026: **191 tests passed** with a real Redis, and **63 browser steps** passed in
Microsoft Edge. Set `TEST_REDIS_URL` to include the Redis queue tests. [docs/TESTING.md](docs/TESTING.md)
explains what is and is not covered.

## Deployment

The intended setup is Vercel for the web app, Render for the API and queue, and MongoDB Atlas for data. Follow
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), including the checks after the first deployment. The web build
downloads its fonts from Google Fonts, so it needs network access.

## Known limitations

- Vector search runs in the API process. Beyond roughly ten thousand chunks it should move to a vector index.
- Indexes cover the default branch, up to 150 files and 400 chunks.
- Gemini's free tier limits embeddings to 100 a minute, so large repositories take a few minutes.
- Live presence assumes a single API instance; running several needs the Socket.IO Redis adapter.
- GitHub sign-in, private repositories and webhooks are tested with stand-ins, not against GitHub.
- No real email has been sent yet. In development without a mail key, emails are printed to the API's terminal.
- Confirming an email address is not yet required for anything.
- Browsers other than Edge have not been checked, and there has been no load test.

## Documentation

| Document | Contents |
| --- | --- |
| [Architecture](docs/ARCHITECTURE.md) | Runtime pieces, code layout and main flows |
| [API reference](docs/API.md) | Every endpoint, with errors and paging |
| [Database](docs/DATABASE.md) | Collections, indexes and retention |
| [Security](docs/SECURITY.md) | Protections and known gaps |
| [Testing](docs/TESTING.md) | Test suites and coverage |
| [Deployment](docs/DEPLOYMENT.md) | Hosting steps and environment variables |
