# TODO by phase

A phase is complete when its items are done, `npm run lint`, `npm test` and `npm run build` pass, and the
stated check passes. Blocked items are listed with the reason.

## Phase 0: backup and audit
- [x] Backup, restore test, database export, baseline, architecture and audit documents

## Phase 1: backend infrastructure and security
Check: a failing job retries; production refuses to start without Redis; a reused refresh token ends the session.
- [x] In-range dependency fixes (A7)
- [x] Production rules for environment and secrets (A3, A5)
- [x] Redis required in production, readiness endpoint, limiter fails closed for auth (A2)
- [x] Real job retries and stale job sweep (A1)
- [x] Refresh sessions with rotation and reuse detection, issuer and audience (A4, A5)
- [x] Integration test against a real Redis
- [x] Password reset and email confirmation, with tests and pages
- [x] Logs without query strings; 72-byte password limit
- [ ] Real email delivery (blocked: needs a Resend API key and a verified domain)

## Phase 2: database and API architecture
Check: a viewer cannot edit; deleting an account removes its data; migration has a dry run.
- [x] Board roles, invite expiry and revocation (B1)
- [x] Change password and delete account (B2)
- [x] Typed review schema (B3)
- [x] Migration runner with dry run; legacy task left in place unless approved (B4)
- [x] API reference document
- [x] Cursor paging, job filter and totals over all records
- [x] One job per repository under simultaneous requests
- [x] Private repository access re-checked before answering from an index
- [x] Indexes verified against query plans; database document
- [ ] Private repository check against real GitHub (blocked: no OAuth credentials)

## Phase 3: frontend redesign and functionality
Check: browser tests in the repository pass; keyboard walkthrough works; no phone overflow.
- [x] Design refinements and shared page patterns
- [x] Settings: sessions, password, account, theme
- [x] Board roles and invites in the interface
- [x] Browser tests committed (C2)

## Phase 4: GitHub and repository management
Check: browse a public repository's files, README, branches and commits from the interface.
- [x] Connect repositories and list them (D2)
- [x] File tree, file viewer, README, branches, commits
- [x] GitHub sign-in: code and tests; live use needs OAuth credentials from the owner (D1)

## Phase 5: AI code intelligence and RAG
Check: re-indexing an unchanged repository downloads and embeds nothing new.
- [x] Incremental indexing by file hash (E1)
- [x] Ask about an open file; explain architecture
- [x] Documentation generation and issue analysis (E2)

## Phase 6: background jobs and real time
Check: the worker runs as its own process; every job shows attempts, duration and log.
- [x] Separate worker entry point (F1)
- [x] Job history with logs and retry (F2)
- [x] Notifications over sockets

## Phase 7: developer productivity
Check: a new account sees real activity after its first actions.
- [x] Activity feed and repository activity on the dashboard
- [x] Recent analyses and job statistics

## Phase 8: QA and deployment readiness
Check: full browser run passes; container images build if Docker is running; deployment guide is current.
- [x] Full regression, security pass, documentation
- [x] Proxy hop check instructions (A6); no deployment without permission
- [ ] Container images build (blocked: Docker was not running)

## Deferred (needs the owner or a later decision)
- [ ] Email: add `RESEND_API_KEY` and `MAIL_FROM` on the host, then send one real reset
- [ ] Decide whether an unconfirmed address should be blocked from anything (today: nothing)
- [ ] Replace the rejected `GITHUB_TOKEN` in `apps/backend/.env`
- [ ] BullMQ 6 upgrade, to clear 3 moderate advisories (major version)
- [ ] 2 moderate advisories in `nodemon`'s `minimatch` (development only)
- [ ] Run `docker compose up --build` once Docker is running
- [ ] Confirm where the backend is hosted (Railway services are connected to the repository) and check its
  variables against `docs/DEPLOYMENT.md`, which assumes Render
- [ ] Open the Vercel preview and check which backend it calls
- [ ] Review the branch, then merge to `main` (likely to deploy)
- [ ] Edit local `apps/backend/.env`: `NODE_ENV=development`, `CLIENT_URL=http://localhost:3000`, new `REDIS_URL` or none
- [ ] A hosted Redis before any deployment (the configured one no longer resolves)
- [ ] Apply the data migration to the real database: `npm run migrate -w apps/backend -- --apply` (1 task)
- [ ] Register a GitHub App (read-only Contents) with callback `<CLIENT_URL>/api/v1/auth/github/callback`, set the three variables, then test a real sign-in and a private repository

## Second pass: Phases 3 to 8 against the master prompt (started 26 Dec 2026)

Gaps found by reading the code. Everything else in the prompt already exists.

### Phase 3
- [x] Projects (a board is a project): description, linked public repositories, list with search and filter,
      overview with members and activity, settings, delete with confirmation
- [x] Breadcrumbs, profile menu

### Phase 4
- [x] Pull request list and detail, commit detail
- [x] List and search the repositories a connected GitHub account can reach (tested with a fake account)
- [x] Signed, de-duplicated GitHub webhooks (tested with signed test requests)
- [ ] Blocked: live OAuth sign-in, account repository list and webhook deliveries from GitHub (needs a GitHub App)

### Phase 5
- [x] Saved conversations per repository (history kept by the server)
- [x] Keep secrets out of the index; cap model output tokens
- [ ] Note: re-index repositories indexed before this, so that redaction applies to them

### Phase 6
- [x] Cancel a queued or running job; overall time limit per job

### Phase 7
- [x] Task due dates; search, filter and sort on the board; tasks assigned to you
- [x] Search across projects, tasks, repositories, conversations, analyses and reviews
- [x] Notification preferences; assignment and "ready" notifications

### Phase 8
- [x] Full-journey browser check, security and performance review, SECURITY.md, TESTING.md
- [ ] Final report and the last browser checks that need GitHub

### Needs the owner (approval or credentials)
- [ ] Push the local commits on `overnight/phase-work`; merge to `main` (likely deploys)
- [ ] A working `GITHUB_TOKEN` in `apps/backend/.env` (the current one is rejected by GitHub)
- [ ] A GitHub App, to test sign-in, private repositories, the account list and webhooks for real
- [ ] A Resend key and verified domain, for real email
- [ ] Confirm where the API is hosted before any release

### Future, not started
- BullMQ 6 (clears the three production advisories); compress large API responses (a 500-task board is 278 KB)
- A `script-src` content security policy; two-step sign-in; a text index if search outgrows its limits
- Project templates were deliberately not built
