# Deployment

The web app runs on Vercel, the API on Render, data in MongoDB Atlas, and the queue in a Redis-compatible
store. **This version has not been deployed.** The steps below are prepared but unverified in production.

## Before you start

- [render.yaml](../render.yaml) creates the API and its queue. If your host deploys a branch automatically,
  merging or pushing to that branch releases it.
- Everyone who is signed in will have to sign in once more, because the session format changed.
- If you have data from the first version of the app, back it up, then run
  `npm run migrate -w apps/backend` (shows changes) and `npm run migrate -w apps/backend -- --apply`.

## Steps

1. **MongoDB Atlas:** create a cluster and a database user, allow access from your API host, and copy the
   connection string.
2. **Render:** New → Blueprint → this repository. Enter `MONGODB_URI`, `CLIENT_URL`, `GEMINI_API_KEY` and
   `GITHUB_TOKEN` when asked. The JWT secrets are generated.
3. **Vercel:** import the repository with root directory `apps/frontend` and set `NEXT_PUBLIC_API_URL` to the
   Render URL. It is compiled into the app, so redeploy after changing it.
4. Set `CLIENT_URL` on Render to the exact Vercel production URL (https, no trailing slash) and redeploy.

The API will not start in production without Redis, with JWT secrets that are short or equal, or with a
`CLIENT_URL` that is not a public https address. The queue's eviction policy must be `noeviction`.

## Environment variables

The API checks these when it starts and stops with a message if one is missing or wrong.
[apps/backend/.env.example](../apps/backend/.env.example) shows the format.

| Variable | Needed | What it is |
| --- | --- | --- |
| `MONGODB_URI` | yes | Database connection string. `DB_NAME` overrides the database it names |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | yes | Long random strings, 32 characters or more and different in production |
| `CLIENT_URL` | in production | Web origins allowed to call the API, comma separated |
| `REDIS_URL` (or `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD`) | in production | Cache, rate limits and job queue |
| `GEMINI_API_KEY` | for AI features | Google AI Studio key |
| `GITHUB_TOKEN` | no | Raises GitHub's limit from 60 requests an hour. No scopes needed |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY` | no | GitHub sign-in, all three together |
| `GITHUB_WEBHOOK_SECRET` | no | Webhooks |
| `RESEND_API_KEY`, `MAIL_FROM` | no | Account email, both together |
| `NODE_ENV`, `PORT`, `TRUST_PROXY` | no | Set by `render.yaml` or the host |
| `RUN_WORKER`, `DISABLE_REDIS` | no | Separate worker; in-memory mode for development |
| `JWT_ACCESS_EXPIRE`, `JWT_REFRESH_EXPIRE`, `SESSION_MAX_DAYS` | no | Token and session lifetimes |
| `GEMINI_MODELS`, `GEMINI_EMBED_MODEL`, `AI_MAX_OUTPUT_TOKENS` | no | Model choice and answer length |
| `AI_DAILY_LIMIT`, `AI_DEMO_DAILY_LIMIT`, `AI_DEMO_GLOBAL_LIMIT` | no | AI requests a day |
| `INDEX_MAX_FILES`, `INDEX_MAX_CHUNKS`, `INDEX_MAX_PER_USER`, `INDEX_TIMEOUT_SECONDS` | no | Indexing limits |

The web app needs `NEXT_PUBLIC_API_URL` at build time. `API_PROXY_URL` can send the sign-in rewrite elsewhere.

## GitHub sign-in (optional)

Register a GitHub App with read-only **Contents** and **Pull requests** permissions and the callback URL
`<CLIENT_URL>/api/v1/auth/github/callback`. Set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and
`TOKEN_ENCRYPTION_KEY` (32 characters or more) on the API. The button appears when all three are set. Test a
sign-in and a private repository afterwards: neither has been tried against GitHub yet.

## GitHub webhooks (optional)

Keeps connected repositories current without pressing Sync. Set `GITHUB_WEBHOOK_SECRET` (16 random characters
or more) on the API. In the GitHub App (or a repository's settings) add a webhook:

- URL: `<API address>/api/v1/webhooks/github`, content type `application/json`, the same secret
- Events: **Pushes** and **Repositories**

Without the variable the address answers `404`. It has been tested with signed test requests only, not with
deliveries from GitHub.

## Account email (needed for password reset)

Without it the app works, but there is no "Forgot your password?" link and addresses cannot be confirmed.

1. Create a [Resend](https://resend.com) account and **verify a domain you control**. Without one, Resend only
   delivers to your own address.
2. On the API set `RESEND_API_KEY` and `MAIL_FROM` (for example `DevPlatform <no-reply@your-domain>`). The API
   will not start with only one of them.
3. `CLIENT_URL` is used to build the links; its first entry must be the public web address.
4. Ask for a reset for your own account and follow the link.

It sends over HTTPS rather than SMTP, because Render's free web services block the SMTP ports. **No message has
been sent through Resend yet:** the request format is tested against a local stand-in.

## Running the worker separately (optional)

Indexing runs inside the API by default. To move it out, run a second service with the same variables:

```
npm run start:worker -w apps/backend
```

and set `RUN_WORKER=false` on the API. Check your host's pricing for background services first.

## After the first deployment

1. `GET /health` answers `ok` and `GET /ready` answers `ready`.
2. Sign in, reload the page (you should stay signed in), sign out.
3. Index a small repository and watch it on the Jobs screen.
4. **Check the proxy hop count**, which decides whose address the rate limits see:
   - Find your own public IP address.
   - Sign in, open any screen, and read the `ip` field in the API log for `/api/v1/auth/login` and for
     `/api/v1/boards`.
   - `/boards` comes straight from your browser, so it should show your address. If it shows something else,
     there are more proxies than `TRUST_PROXY` allows for: raise it by one and check again.
   - `/auth/login` passes through Vercel first and may show Vercel's address. That means sign-up and demo
     limits are shared by all visitors. Raising `TRUST_PROXY` to cover the extra hop would let someone calling
     the API directly choose their own address, so only do that if the direct route is closed to them.
     Password guessing stays limited either way, because sign-in is also limited per account.

## Backups

Nothing backs the database up for you. Free MongoDB Atlas clusters have no automatic backups, so export on a
schedule with `mongodump --uri "$MONGODB_URI" --archive=backup.gz --gzip`, keep the file away from the
repository, and try `mongorestore` into a scratch database now and then. Always take one before a migration.
Redis holds only the cache, rate limits and queued jobs, and needs no backup.

## Watching it

- Point an uptime check at `/health` (database) and `/ready` (database and Redis).
- Production logs are one JSON object per line. Every response has an `X-Request-Id` that appears in its log line,
  and unexpected errors are logged at `error` level with it.
- No error-tracking service is connected. To add one, report from `middleware/errorHandler.ts` (requests),
  `services/jobs.ts` (jobs) and the web app's `dashboard/error.tsx`.
- On `SIGTERM` the API and worker stop taking connections, finish with the queue and database, and exit within
  10 seconds (30 for a separate worker).

## Rolling back

Redeploy the previous commit on each host. The data migration rewrites tasks from the first version (it moves
them to their creator's board and removes the old `assignee` field), so restore your backup if you need to go
back to that version.
