# Handoff

Read this, `OVERNIGHT_PROGRESS.md`, `OVERNIGHT_TODO.md` and `git status` before continuing.

## State
- Branch `overnight/phase-work`. Backup branch `backup/rebuild-2026-12-26` (`ae653c3`). Never rewrite either.
- Current phase: 7. Next action: an activity feed endpoint built from existing records (tasks, jobs, analyses,
  reviews, repositories), shown on the dashboard with repository activity, recent analyses and job statistics.
  Browser checks: start API on 5055 (`RUN_WORKER=false`), `node dist/worker.js` with the same variables, web on
  3055, then `WEB=http://localhost:3055 npm run e2e`.

## Rules in force
No pushes, deployments, purchases, destructive Git commands or database changes to real data without the
owner's permission. Do not edit `.env` files. Do not stop the owner's dev servers.

## Environment
- The owner's dev servers run on ports 3000 and 5000. Test on other ports (API 5055, web 3055).
- MongoDB is local. Tests use `devplatform_test`.
- The Redis host in `apps/backend/.env` does not resolve. For real-Redis tests, packages are unpacked in WSL at
  `/tmp/devplatform-redis` (lost on reboot). Start:
  `/tmp/devplatform-redis/redis-server --port 6399 --save ''` with `LD_LIBRARY_PATH` set to the unpacked libs,
  then `TEST_REDIS_URL=redis://127.0.0.1:6399 npm test`.
- About 8 GB of RAM. Watch the node process count after bulk file edits (a past `next dev` runaway).

## Defaults chosen (change on request)
Fail closed for auth limits in production; forced sign-in once after the session change; BullMQ 6 deferred;
the legacy task is left untouched.
