# Handoff

Read this, `OVERNIGHT_PROGRESS.md`, `OVERNIGHT_TODO.md` and `git status` before continuing.

## State
- Branch `overnight/phase-work`. Backup branch `backup/rebuild-2026-12-26` (`ae653c3`). Never rewrite either.
- All phases (0 to 8) are done; container builds are not verified. Phase 1 was rechecked afterwards and gained
  password reset and email confirmation; real delivery is blocked on a Resend key and a verified domain.
- Phase 2 was rechecked: paging, one-job-per-repository, private access checks and indexes. See `docs/DATABASE.md`.
- A second pass against the Phase 3 to 8 master prompt followed (26 Dec 2026): see `FINAL_DELIVERY_REPORT.md`.
- The newest commits are local. The pushed branch does not have them until the owner approves a push.
- The branch is pushed to GitHub with the owner's approval and includes `main` up to `782faa1`. It is not merged
  into `main`. Vercel built a preview from the first push; the preview has not been opened or tested.
- Merging to `main` is likely to deploy: Vercel deploys production from `main`, and Railway services are also
  connected to the repository. `docs/DEPLOYMENT.md` assumes Render and Vercel, so confirm where the backend
  actually runs, and its variables, first.
- Next action: the owner's decisions, under "Needs the owner" and "Deferred" in `OVERNIGHT_TODO.md`.
- Browser checks: API on 5055 (built, `DISABLE_REDIS=true`, its own `MONGODB_URI` and `DB_NAME`, because `.env`
  sets `DB_NAME`), web built with `NEXT_PUBLIC_API_URL=http://localhost:5055` and served on 3055, then
  `WEB=http://localhost:3055 npm run e2e`. Rebuild the web app with the default address afterwards. See
  `docs/TESTING.md`; without a working `GITHUB_TOKEN` a full run can exhaust GitHub's hourly limit.

## Rules in force
No pushes, deployments, purchases, destructive Git commands or database changes to real data without the
owner's permission. Do not edit `.env` files. Do not stop the owner's dev servers.

## Environment
- The owner's dev servers run on ports 3000 and 5000. Test on other ports (API 5055, web 3055).
- MongoDB is local. Tests use `devplatform_test`.
- The Redis host in `apps/backend/.env` does not resolve. For real-Redis tests, unpack a temporary one in WSL
  (nothing is installed): `apt-get download redis-server redis-tools` using its own lists directory, `dpkg-deb -x`,
  then run `usr/bin/redis-check-rdb` through a symlink named `redis-server` with `--port 6399`, and
  `TEST_REDIS_URL=redis://127.0.0.1:6399 npm test`. WSL clears `/tmp` when it stops, so unpack and start in one
  session. Stop it with `SHUTDOWN NOSAVE` on that port.
- The recovery browser check needs `API_LOG` set to the development API's output file; the paging check needs
  `E2E_MONGODB_URI` set to the test API's database. Without them they are skipped.
- About 8 GB of RAM. Watch the node process count after bulk file edits (a past `next dev` runaway).

## Defaults chosen (change on request)
Fail closed for auth limits in production; forced sign-in once after the session change; BullMQ 6 deferred;
the legacy task is left untouched.
