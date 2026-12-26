# API reference

Base path `/api/v1`. Send `Authorization: Bearer <access token>` on everything except sign-in and refresh.

Success: `{ "success": true, "data": ..., "meta": ... }` (`meta` only where noted). Failure:
`{ "success": false, "message": "...", "code": "..." }`. Database design is in [DATABASE.md](DATABASE.md).

| Status | Meaning |
| --- | --- |
| 400 | The input is invalid; `message` names the field |
| 401 | Missing, expired or revoked credentials |
| 403 | You can see this, but your role does not allow the action |
| 404 | Does not exist, or belongs to someone else |
| 409 | Already exists |
| 429 | Rate limit or daily AI quota |
| 503 | A dependency is unavailable |

Branch on `code`, not on the message: `bad_request`, `invalid_body`, `payload_too_large` (over 300 KB),
`unauthorized`, `forbidden`, `not_found`, `email_taken`, `duplicate`, `busy`, `rate_limited`, `quota`,
`limiter_down`, `queue_down`, `internal`, and more specific ones for AI, GitHub and email failures.

## Paged lists

`GET /analyses` (`?repository=owner/name`), `/reviews`, `/jobs` and `/notifications` return the newest first. `limit` (1 to 100) sets the
page size, and `meta.nextCursor` is passed back as `cursor` for the next page; `null` means there is no more.
The cursor names the last record seen, so new records do not shift later pages. Boards, repositories, indexes
and sessions have small fixed limits and are returned whole.

```http
GET /api/v1/reviews?limit=2
Authorization: Bearer <access token>

200 OK
{
  "success": true,
  "data": [
    { "id": "66f1...", "title": "acme/api #42: Add refresh", "verdict": "comment",
      "createdAt": "2026-12-26T09:12:00.000Z", "findingCount": 3 },
    { "id": "66f0...", "title": "Pasted diff", "verdict": "approve",
      "createdAt": "2026-12-25T17:40:00.000Z", "findingCount": 0 }
  ],
  "meta": { "nextCursor": "MTc5ODE5NjQwMDAwMF82NmYw..." }
}
```

```http
POST /api/v1/boards/66e0.../tasks
Authorization: Bearer <access token>
Content-Type: application/json

{ "title": "Add a refresh endpoint", "priority": "high" }

201 Created
{ "success": true, "data": { "_id": "66f2...", "title": "Add a refresh endpoint", "status": "todo", ... } }
```

A viewer sending that request receives:

```json
{ "success": false, "message": "You can view this board but not change it", "code": "forbidden" }
```

## Sign-in and sessions

The refresh token travels in an `HttpOnly` cookie limited to `/api/v1/auth`. Each refresh replaces it. Reusing
a replaced token ends the session. Sessions end 30 days after sign-in.

| Method and path | Body | Notes |
| --- | --- | --- |
| `POST /auth/register` | `name`, `email`, `password` (8 characters to 72 bytes) | Returns user and access token; emails a confirmation link |
| `POST /auth/login` | `email`, `password` | |
| `POST /auth/demo` | | Temporary account with sample data |
| `POST /auth/refresh` | | `204` when there is no cookie |
| `POST /auth/logout` | | Ends this session |
| `POST /auth/logout-all` | | Ends every session |
| `GET /auth/sessions` | | Signed-in devices; `current` marks this one |
| `DELETE /auth/sessions/:id` | | |
| `GET /auth/providers` | | `github` and `email`: what this server can offer |

## Password reset and email confirmation

Links carry a random one-time token after `#`, which the browser does not send to any server. Only its hash is
stored. A newer link replaces the older one. With no mail provider these answer `503`.

| Method and path | Body | Notes |
| --- | --- | --- |
| `POST /auth/password/forgot` | `email` | Same answer whether or not the account exists; 3 per address per hour |
| `POST /auth/password/reset` | `token`, `password` | Link lasts 30 minutes. Ends every session |
| `POST /auth/email/verify` | `token` | Link lasts 24 hours |
| `POST /auth/email/resend` | | Signed in; 3 per hour. `sent: false` if already confirmed |

A reset confirms the address. If it had not been confirmed before, the reset also disconnects GitHub, so that
someone who signed up with another person's address keeps no way in. Confirmation is shown in Settings but is
not required to use the app.

## Account

| Method and path | Body | Notes |
| --- | --- | --- |
| `GET /account` | | Profile |
| `PATCH /account` | `name` | |
| `PUT /account/notifications` | `muted`: any of `jobs`, `analyses`, `tasks`, `projects`, `repositories` | Turns those kinds of notification off |
| `POST /account/password` | `currentPassword`, `newPassword` | Ends other sessions |
| `DELETE /account` | `password` (not for demo accounts) | Removes your data; shared boards pass to a member |

## Projects, boards and tasks

A board is a project: it has a name, a description, members, tasks and linked repositories. Roles: **viewer**
reads; **editor** also changes tasks and linked repositories; **owner** also manages the project and its members.

| Method and path | Needs | Body |
| --- | --- | --- |
| `GET /boards` | member | Each with `tasks: { total, done }` |
| `POST /boards` | | `name`, optional `description` (at most 10 owned) |
| `POST /boards/join` | | `code` |
| `GET /boards/:id` | viewer | |
| `PATCH /boards/:id` | owner | `name`, `description` |
| `POST /boards/:id/repositories` | editor | `repositoryId` of a public repository you connected |
| `DELETE /boards/:id/repositories/:owner/:repo` | editor | |
| `DELETE /boards/:id` | owner | |
| `POST /boards/:id/invite` | owner | `role` (`editor` or `viewer`), `expiresInDays` (1 to 30) |
| `DELETE /boards/:id/invite` | owner | |
| `PATCH /boards/:id/members/:userId` | owner | `role` |
| `DELETE /boards/:id/members/:userId` | owner, or yourself | |
| `POST /boards/:id/tasks` | editor | `title`, optional `description`, `priority`, `status`, `estimateHours`, `files`, `dueDate` (`YYYY-MM-DD`) |
| `POST /boards/:id/tasks/bulk` | editor | `tasks` (1 to 20), `origin` |
| `PATCH /tasks/:id` | editor | `title`, `description`, `priority`, `status`, `order`, `assigneeId`, `dueDate` (`null` clears it). Someone newly assigned by another person is notified |
| `GET /tasks/mine` | member | Up to 8 unfinished tasks assigned to you: due dates first, soonest first |
| `DELETE /tasks/:id` | editor | |

## Search

| Method and path | Result |
| --- | --- |
| `GET /search?q=` | Up to 5 matches of each kind: projects, tasks, repositories, conversations, analyses and reviews. `more` says a kind has others |
| `GET /search?q=&type=&cursor=` | One kind, 20 a page |

`q` is 2 to 100 characters, matched literally and ignoring case against names, titles, descriptions and the
questions asked. Only your own records and the projects you belong to are searched. 120 requests a minute.

## Connected repositories

| Method and path | Notes |
| --- | --- |
| `GET /repositories` | Each with its index status, including whether it is out of date |
| `POST /repositories` | `url`. Public repositories, or private ones if you connected GitHub |
| `GET, DELETE /repositories/:id` | |
| `POST /repositories/:id/sync` | Refresh details and the newest commit |
| `GET /repositories/:id/branches`, `/tree?ref=` | |
| `GET /repositories/:id/commits?ref=`, `/commits/:sha` | A page of history; one commit with its changed files |
| `GET /repositories/:id/pulls?state=`, `/pulls/:number` | `open`, `closed` or `all`; one with description and files |
| `GET /repositories/available?q=` | Repositories your connected GitHub account can reach |
| `GET /repositories/:id/file?ref=&path=` | Up to 200 KB; binary files return no content |
| `GET /repositories/:id/readme` | |

## GitHub sign-in (optional)

Active only when `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `TOKEN_ENCRYPTION_KEY` are set.

| Method and path | Notes |
| --- | --- |
| `GET /auth/providers` | Whether GitHub is offered |
| `GET /auth/github/start` (`?link=1` to connect an account) | Redirects to GitHub |
| `GET /auth/github/callback` | Signs in, or connects, then redirects to the app |
| `DELETE /account/github` | Requires that a password is set |

The commit, pull request and available lists are paged by GitHub, 30 at a time, with the same `cursor` and
`meta.nextCursor`. Patches are cut at 20,000 characters and 50 files.

## Webhooks

`POST /webhooks/github` takes no token; the `X-Hub-Signature-256` header must match the shared secret. A
delivery already handled answers `duplicate: true`. A push to the default branch updates the newest commit of
everyone's copy of that repository and notifies them (for a private one, only while they can still read it).
Making a repository private also unlinks it from projects.

## Repositories and AI

Streaming endpoints respond with Server-Sent Events: `token`, then `done`, or `error`. Asking also sends
`retrieval` first, with the sources.

For a private repository, asking, planning and analysing check that you can still read it on GitHub, and answer
`404` if you cannot.

| Method and path | Body |
| --- | --- |
| `GET /indexes`, `GET /indexes/:id`, `DELETE /indexes/:id` | |
| `POST /indexes` | `url`. Simultaneous requests start one job |
| `POST /indexes/:id/ask` (stream) | `question`, optional `conversationId` and `focusPath`. `done` names the conversation |
| `GET /conversations?indexId=`, `GET, DELETE /conversations/:id` | Saved questions and answers; the list is paged |
| `GET /reviews`, `GET /reviews/:id`, `DELETE /reviews/:id` | |
| `POST /reviews` | `url` of a public pull request, or `diff` |
| `POST /planner` | `goal`, optional `indexId` |
| `POST /code/explain` (stream) | `code`, `language` |
| `POST /code/debug` (stream) | `code`, `language`, `error` |
| `POST /repos/health` | `url` |
| `POST /repos/summary` (stream) | `url` |
| `GET /insights` | |
| `GET /activity` (`?boardId=`) | The 20 most recent things that happened, for you or for one project |
| `GET /analyses`, `GET, DELETE /analyses/:id` | The list is paged. Reading one from a private repository checks that you can still read it on GitHub |
| `POST /analyses/documents/:indexId` (stream) | `kind`: `architecture`, `readme` or `api` |
| `POST /analyses/issues/:indexId` | `url` of an issue in that repository, or `text` |

## Jobs and notifications

| Method and path | Result |
| --- | --- |
| `GET /jobs` (`?status=`) | Runs (50 a page), each with `latest` if it is the newest for its repository, and totals over all runs |
| `GET /jobs/:id` | One run with its log |
| `POST /jobs/:id/retry` | Runs a failed or cancelled job again. `400` for any other status, `409` if the repository is busy |
| `POST /jobs/:id/cancel` | Stops an unfinished job. `400` if it has finished, `409` with code `too_late` while its results are being saved |
| `GET /notifications` | Notifications (30 a page) and the unread count |
| `POST /notifications/read` | Marks `id` as read, or all of them when `id` is left out |

A job is `queued`, `running`, `retrying`, `succeeded`, `failed` or `cancelled`. A running job notices that it was
cancelled at its next checkpoint (between download batches, after a rate-limit wait and before saving), so it
may keep working for a few seconds after the call returns. It does not write anything after that. A repository
that was indexed before keeps its previous index.

## Data migrations

`npm run migrate -w apps/backend` shows pending changes without writing. Add `-- --apply` to make them, after
backing up the database.
