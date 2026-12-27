# Overnight progress

## Phase 0: backup and audit — complete (verified 26 Dec 2026)

- Archive of all 147 files, restore-tested byte for byte: `C:\Users\hp\Documents\devplatform-backups\2026-12-26\working-tree.tgz`
- Branch `backup/rebuild-2026-12-26`, commit `ae653c3`; `main` untouched at `710d9e7`
- Git bundle in the same folder, verified by cloning it
- Read-only database export (4 users, 1 task) in `...\2026-12-26\database` (contains password hashes; keep private)
- Baseline: lint clean, 56/56 tests, build succeeds, 6 advisories
- Documents: `docs/ARCHITECTURE.md`, `docs/AUDIT.md`
- Work branch: `overnight/phase-work`

## Phase 1: backend infrastructure and security — complete (verified 26 Dec 2026)

- Dependencies: `ws`, `engine.io-client`, `axios` patched; `ioredis` realigned. 3 moderate advisories remain
  (inside BullMQ 5)
- Production now refuses to start without Redis, with weak or equal JWT secrets, or with a non-https client URL
- `/ready` added; auth limits and AI quotas fail closed in production
- Jobs retry temporary failures with backoff; permanent failures do not; stale jobs are failed at start-up
- Refresh sessions rotate, detect reuse, expire after 30 days; sign out one device or all
- Fixed a leaked Redis connection in the queue's `close()`
- Verified: lint clean, 77/77 tests with a real Redis, both builds, production start refused without Redis,
  5/5 browser checks (cookie rotation, two tabs, indexing through BullMQ, sign-out revocation)
- Note: everyone is signed out once, because the token format changed

## Phase 2: database and API architecture — complete (verified 26 Dec 2026)

- Board roles (owner, editor, viewer); invites expire and can be replaced or revoked; members can be removed
- Account API: rename, change password (ends other sessions), delete account (shared boards pass to a member)
- Review documents are typed; migration runner with a dry run by default
- `docs/API.md` written; `e2e/` browser suite added (`npm run e2e`)
- TypeScript 6 fix: `types: ["node"]`, without which new `ts-node` entry points failed to compile
- Verified: lint clean, 88/88 tests with real Redis, both builds, 7/7 browser checks
- The migration was dry-run on the real database (1 legacy task found) and **not applied**

## Phase 3: frontend redesign and functionality — complete (verified 26 Dec 2026)

- Settings: profile, theme (system, light, dark), password, signed-in devices, account deletion
- Board sharing panel: invite links by role, member roles, remove, leave, rename, delete
- "G then letter" shortcuts with a help list; command palette opens boards and repositories
- Error boundary per screen; browser tab titles follow the screen
- Accessibility: fixed text colours below 4.5:1 contrast; read-only cards are no longer announced as disabled
- Verified: lint clean, both builds, 15/15 browser checks with no console errors, no sideways scroll on a phone

## Phase 4: GitHub and repository management — complete except live OAuth (verified 26 Dec 2026)

- Connect repositories; browse the file tree, files, commits, branches and README; sync; index and ask
- GitHub sign-in and account connection, tokens encrypted, private repositories through the user's own token
- Security: path and branch validation; server token never serves private code; no account joining by email
- Verified: 101/101 backend tests, lint clean, both builds, 20/20 browser checks (repository checks use real GitHub)
- **Not verified:** a real GitHub sign-in or private repository (no OAuth credentials)

## Phase 5: AI code intelligence and RAG — complete (verified 26 Dec 2026)

- Incremental indexing by Git blob hash: an unchanged repository downloads and embeds nothing
- Questions about a chosen file, from the repository browser
- Architecture, README and API documents from the code; issue analysis that drops unretrieved files; both saved
- Verified: 108/108 backend tests, lint clean, both builds, 7/7 browser checks using real GitHub and Gemini
- Retrieval ranking is unchanged; the evaluation will be re-run in phase 8

## Phase 6: background jobs and real time — complete (verified 26 Dec 2026)

- `worker.ts` runs indexing as its own process; its live events reach the browser through a Redis relay
- Every run is recorded with attempts, duration and log; Jobs screen with retry; saved and live notifications
- Fixed: dialogs opened from the blurred header were trapped inside it; live counters restarted from zero
- Verified: 114/114 backend tests with real Redis, lint clean, both builds, and 27/27 browser checks in one run
  with the API started with `RUN_WORKER=false` and the worker separate (real GitHub and Gemini)
- **Not verified:** the Compose `worker` service (no container build here); a separate worker on Render (not configured)
- Found: GitHub rejects the `GITHUB_TOKEN` in the local `.env`; the app carries on without it

## Phase 7: developer productivity — complete (verified 26 Dec 2026)

- Activity feed from real records (repositories, index runs, analyses, reviews, tasks); nothing extra is stored
- Overview: activity, job totals, recent analyses, latest commits of up to three connected repositories
- Saved analyses and reviews open directly from a link
- Verified: 117/117 backend tests, lint clean, both builds, 31/31 browser checks in one run
  (including: a new account sees its first actions, and the overview fits a phone)

## Phase 8: QA and deployment readiness — done except container builds (verified 26 Dec 2026)

- Fresh clone: `npm ci`, lint, 119/119 tests and both builds pass. The first web build failed because Google
  Fonts could not be reached; the retry passed
- Browser suite: 31/31 in one run with a separate worker. Application code has not changed since that run
- Security: no secrets found in tracked files or local commits; every private route refuses a missing or forged
  session (new test)
- Advisories: 5 moderate, none fixed here. 3 inside BullMQ 5; 2 in `nodemon`'s `minimatch` (development only)
- Retrieval evaluation re-run: Hit@1 80%, Hit@5 98%, MRR 0.865 on 156 chunks (was 86% on 96 chunks)
- `docs/DEPLOYMENT.md` written, including the proxy hop check
- Mistake, corrected: while adding the access test I overwrote the existing `test/access.test.ts`. The drop in
  the test count showed it; the committed file was restored unchanged and the new test has its own file
- **Not verified:** container builds and the Compose worker (Docker was not running), the CI run, a real
  deployment, the proxy hop count, GitHub sign-in, browsers other than Edge, screen readers

## After Phase 8 (26 Dec 2026)

- Pushed `overnight/phase-work` with the owner's approval; `main` unchanged. Vercel built a preview successfully
  (not opened or tested)
- GitHub's `main` had one commit not seen locally (`782faa1`, adds `render.yaml`). Merged it into the branch and
  kept the branch's `render.yaml`. No file other than these notes changed, so tests were not re-run

## Phase 1 revisited: account email and two log/password fixes (26 Dec 2026)

Checked against the Phase 1 instruction. Phase 0 backup re-verified first: the archive restores (147 files, all
checksums match) and the Git bundle verifies. The rest of Phase 1 was already in place; these gaps were closed:

- Password reset and email confirmation: one-time hashed tokens, Resend adapter over HTTPS, three web pages.
  Off, and saying so, when no provider is configured; in development each email is printed to the terminal
- Request and error logs no longer include query strings
- New passwords are limited to 72 bytes, not 72 characters

**Passed:** backend lint; 139/139 tests with a real Redis (20 new); both builds; frontend lint; 19/19 browser
checks (auth, recovery, boards, settings, navigation) with no console errors.
**Failed:** none. **Not run:** the other browser specs (repositories, intelligence, jobs, dashboard), whose code
did not change. **Blocked:** real email delivery (no Resend key or domain).
**Audit:** 5 moderate advisories, unchanged.

## Phase 2 revisited: paging, concurrency, private access, indexes (26 Dec 2026)

Proceeded with Phase 1 formally incomplete (real email delivery is blocked); nothing here depends on it. The
tests were written first and run against the old code, where 11 of 13 failed.

- Analyses, reviews, jobs and notifications are cursor-paged; job totals cover every run; jobs filter by status
- Simultaneous index or retry requests start one job (they caused server errors and up to four jobs)
- Private repository indexes are served only while GitHub access lasts
- Missing indexes added; every error reply has a code; `docs/DATABASE.md` written

**Passed:** backend lint; 153 backend tests with a real Redis; both builds; frontend lint; 38/38 browser checks
across all specs, using real GitHub and Gemini, with no console errors.
**Failed:** none. **Blocked:** the private repository check against real GitHub (no OAuth credentials); real email.
**Database:** additive only (new indexes, one new field). No data migrated or deleted.

## Master prompt, second pass (26 Dec 2026)

Phase gate checked: Phase 2 was verified complete before starting. Phase 1 is still waiting on an email provider.

### Phase 3: complete
- Projects screens (list, search, filter, sort, create) and a page per project: task counts, members, activity,
  linked repositories, settings, delete. A board is the project; no second model was added
- Project history (created, edited, linked, joined, left, moved) kept for 90 days
- Breadcrumbs on nested screens; profile menu in the header
- Passed: backend lint, project, activity, API, database and auth-required tests; 13/13 browser checks
  (projects, navigation, boards) with no console errors

### Phase 4: complete except live OAuth and live webhook deliveries
- Pull requests (list, description, changed files, "review this"), commit detail, paged history, About tab with
  analysis history, delete index and disconnect; search connected repositories; list a connected account's
- `POST /webhooks/github`: HMAC signature, each delivery once, push and visibility events
- Passed: backend lint; webhook, GitHub, project, auth-required, job, database and hardening tests (64);
  6/6 repository browser checks against the real GitHub API
- Blocked: no GitHub OAuth credentials, so sign-in, the account list and real deliveries are untested

### Phase 5: complete
- Conversations are saved by the server, listed, reopened with their evidence, continued and deleted; the
  browser no longer supplies history. A stopped answer is kept; a failed one is not
- Credential files are skipped and common secret shapes blanked before storing, embedding or sending
- Model answers capped (`AI_MAX_OUTPUT_TOKENS`); architecture document now names risks
- Passed: backend lint; conversation, intelligence, API, database, auth-required and core tests; 7/7 browser
  checks (conversations, intelligence) using real GitHub and Gemini

### Phase 6: complete
- A queued or running indexing job can be cancelled (refused while results are being saved); a run has a time
  limit (`INDEX_TIMEOUT_SECONDS`); the Jobs screen has Cancel and a Cancelled filter; it and the bell reload
  after a reconnect. AI generation stays as ordinary streamed requests, not queued, because someone is waiting
- Passed: backend lint; 5 new cancel tests; job, queue and socket tests; both builds
- Browser: 4/4 jobs checks with real GitHub and Gemini, after fixing a real bug the check found: a job created
  elsewhere did not appear on an open Jobs screen until it finished. Jobs are now announced when queued

### Phase 7: complete
- Task due dates; board search, filters and sorting; "Assigned to you" on the overview; assignment
  notifications; per-kind notification settings; "ready" notice if you leave during a review or issue analysis
- Search across projects, tasks, repositories, conversations, analyses and reviews (palette and its own page)
- Fixed: saved analyses of a private repository stayed readable after GitHub access was lost
- Passed: lint; 191/191 backend tests with a real Redis, none skipped; 5/5 new browser checks, no console errors

### Phase 8: complete
- Done: `docs/SECURITY.md`, `docs/TESTING.md`, environment variable table, backup and monitoring notes, web
  security headers, journey spec, measurements (below), dependency and secret checks
- Measured on this laptop, production build, board of 500 tasks, 40 sequential requests: p95 board 59 ms
  (278 KB uncompressed), search 21 ms, insights 30 ms, other lists under 20 ms. Web pages load 221 to 389 KB of
  compressed JavaScript
- Browser checks: all 14 files, 63 steps, pass with no console errors (in batches, because of GitHub's hourly
  limit). One more bug found and fixed: a failed index was described as still running
- Final report: `FINAL_DELIVERY_REPORT.md`, status complete with known limitations
- Test servers and the temporary Redis stopped; web app rebuilt with its usual API address

A mistake of mine during this run: one command also started a second full test run in the background. I
stopped that process tree and reran the affected tests alone.
