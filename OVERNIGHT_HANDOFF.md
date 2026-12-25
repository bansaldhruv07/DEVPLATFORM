# Handoff

Read this, `OVERNIGHT_PROGRESS.md`, `OVERNIGHT_TODO.md` and `git status` before continuing.

## State
- Branch `overnight/phase-work`. Backup branch `backup/rebuild-2026-12-26` (`ae653c3`). Never rewrite either.
- Current phase: 1. Next action: apply in-range dependency fixes.

## Rules in force
No pushes, deployments, purchases, destructive Git commands or database changes to real data without the
owner's permission. Do not edit `.env` files. Do not stop the owner's dev servers.

## Environment
- The owner's dev servers run on ports 3000 and 5000. Test on other ports (API 5055, web 3055).
- MongoDB is local. Tests use `devplatform_test`.
- The Redis host in `apps/backend/.env` does not resolve. For real-Redis tests, run Redis inside WSL Ubuntu
  from unpacked Ubuntu packages (no system install).
- About 8 GB of RAM. Watch the node process count after bulk file edits (a past `next dev` runaway).

## Defaults chosen (change on request)
Fail closed for auth limits in production; forced sign-in once after the session change; BullMQ 6 deferred;
the legacy task is left untouched.
