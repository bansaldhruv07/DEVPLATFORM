# DevPlatform: final delivery report

27 December 2026, branch `overnight/phase-work`. Nothing in this pass was pushed or deployed.

## 1. Summary

**Status: COMPLETE WITH KNOWN LIMITATIONS**

DevPlatform is a developer workspace: connect a GitHub repository, ask questions about its code with answers
cited to the line, review changes, plan tasks and track them on a shared board. Phases 3 to 8 of the master
prompt are built and checked, including one browser run through the whole journey. GitHub sign-in and private
repositories, webhooks from GitHub, real email, container builds and deployment are **not verified**: most need
credentials only you can create (section 15).

## 2. What it does

- Accounts: register, sign in, sessions you can end per device, password reset and email confirmation,
  optional GitHub sign-in, demo account, delete account
- Projects with members (owner, editor, viewer), linked repositories and a history
- Repositories: connect, sync, browse files, commits, pull requests and README
- Ask the codebase (streamed, with sources), saved conversations, documents, issue analysis, pull request review,
  explain and debug, planner, repository health score
- Board with live collaboration, due dates, filters and sorting; tasks assigned to you
- Background indexing with progress, retry, cancel and notifications you can turn off by kind
- Search across your work, command palette, keyboard shortcuts, light and dark themes

## 3. Architecture

A Next.js web app talks to an Express API over REST, server-sent events and Socket.IO. MongoDB holds the data,
Redis holds the cache, rate limits and BullMQ queue, and Gemini does embeddings and generation. Indexing runs
inside the API or in a separate worker. See `docs/ARCHITECTURE.md`.

## 4. Frontend

Next.js 16, React 19, Tailwind 4 with its own "drafting table" design tokens, framer-motion and zustand. This pass
added Projects, pull request and commit views, saved conversations, board filters, search, notification settings,
breadcrumbs and a profile menu. Every screen shows real data only; empty, loading and error states are handled.

## 5. Backend

Express 5 and TypeScript, with services injected so tests can substitute GitHub, AI and email. Inputs are
validated with zod, lists are cursor-paged, errors carry codes, `/health` and `/ready` report state.
See `docs/API.md`.

## 6. Database

MongoDB through Mongoose. All changes in this pass are additive (new collections, fields and indexes); no data
was migrated or deleted. See `docs/DATABASE.md`.

## 7. GitHub integration

Repository details, files, commits, branches and pull requests work against the real GitHub API for public
repositories. GitHub sign-in, private repositories, listing your account's repositories and signed webhooks are
built and tested with stand-ins, **but have never run against GitHub**.

## 8. AI and retrieval

Hybrid retrieval (keyword and vector), routed by the shape of the question. The last evaluation, on this
project's backend with 50 labelled questions, gave 80% Hit@1 and 98% Hit@5 (see the README; not rerun in this
pass). Added: conversations kept by the server, secrets removed before code is stored or sent to the model, and
a cap on answer length.

## 9. Background jobs and real-time

BullMQ with three attempts and growing delays, one job per repository, a time limit per run, cancellation, and a
log for each run. Progress and notifications arrive over Socket.IO, with polling while the connection is down.

## 10. Productivity

Due dates, board search and filters, "Assigned to you", assignment notifications, notification preferences,
global search and project history.

## 11. Security

Fixed in this pass: saved analyses of a private repository stayed readable after GitHub access was lost. Added
secret redaction before indexing and web security headers. Details and open items are in `docs/SECURITY.md`. No
third-party review or penetration test has been done.

## 12. Test results

| Check | Result |
| --- | --- |
| `npm run lint` (both apps) | Passes |
| `npm run build` (both apps) | Passes |
| `npm test` with a real Redis | 191 of 191, none skipped |
| Browser checks, 14 files, 63 steps | All pass, no console errors |
| Of which the full journey (register to sign out) | 9 of 9 |
| `npm audit` | 3 moderate in production (inside BullMQ 5), 2 more in development tools |

The `npm test` suite uses stand-ins for GitHub, Gemini and email. Browser checks use the real GitHub and Gemini.

The browser files ran in batches, because of GitHub's hourly limit, not as one run. The overview and projects
files last ran before one later change (the wording shown when indexing fails); everything else ran on the final
code. Only Microsoft Edge was used. There is no automated accessibility audit.

The browser checks found two bugs that the API tests had not, both fixed: a queued job stayed hidden on an open
Jobs screen until it finished, and a failed index was described as still running.

Measured on this laptop with a production build and a board of 500 tasks, 40 requests each: 95th percentile 59 ms
for the board (a 278 KB response), 21 ms for search, 30 ms for insights. Pages load 221 to 389 KB of compressed
JavaScript. There was no load test.

## 13. Known bugs and limits

No open bug is known. Limits:

- There is no workspace switcher above the project level, and no project templates or "recently viewed" list.
- Repositories indexed before this pass should be re-indexed so that secret redaction applies to them.
- Search matches names, titles, descriptions and your questions, not file contents or AI answers.
- "Ready" notifications cover reviews and issue analyses only. Leaving while a document is being written stops it,
  and nothing is saved.
- Vector search runs inside the API; socket presence assumes one API instance.

## 14. Blockers

- Your local `GITHUB_TOKEN` is rejected by GitHub, so calls are anonymous and limited to 60 an hour. Browsing and
  indexing fail with "rate limit reached" once it is used up.
- No GitHub App, so sign-in and webhooks are unverified.
- No Resend key or verified domain, so no real email has been sent.
- Docker was not running, so container builds are unverified.

## 15. Credentials and infrastructure you need to provide

| For | What |
| --- | --- |
| Reliable GitHub access | A new `GITHUB_TOKEN` (no scopes needed) |
| Sign-in, private repositories | A GitHub App with read-only Contents and Pull requests; `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY` |
| Webhooks | `GITHUB_WEBHOOK_SECRET` and the webhook on that App |
| Email | `RESEND_API_KEY`, `MAIL_FROM` and a verified domain |
| Production | MongoDB Atlas, a Redis-compatible store, hosting for both apps, `GEMINI_API_KEY` |

## 16. Deployment readiness

Ready to try, **not deployed or verified**. Read `docs/DEPLOYMENT.md` first. Two cautions: merging to `main` is
likely to release automatically (GitHub shows Vercel and Railway connected), while the guide assumes Render and
Vercel, so confirm where your API actually runs; and everyone signed in will have to sign in once more.

## 17. Run it locally

```bash
npm install
cp apps/backend/.env.example apps/backend/.env      # fill in the secrets and GEMINI_API_KEY
cp apps/frontend/.env.example apps/frontend/.env
npm run dev:backend                                  # http://localhost:5000
npm run dev:frontend                                 # http://localhost:3000, second terminal

npm run lint
npm test                                             # needs MongoDB
npm run build
WEB=http://localhost:3000 npm run e2e                # with both apps running
```

## 18. Next steps

1. Replace the GitHub token.
2. Review the commits, then decide whether to push the branch.
3. Deploy a preview and follow the checks in `docs/DEPLOYMENT.md`. A live link is worth more on a resume than any
   further feature.
4. Set up the GitHub App and test sign-in and webhooks for real.
5. Read the interview notes and practise explaining retrieval, job retries and the session design.
