# Database

MongoDB through Mongoose. Every record belongs to a user or to a board, and every query for it includes that
owner, so knowing an id is never enough to read something.

## Relationships

```mermaid
erDiagram
  User ||--o{ Session : "signs in with"
  User ||--o{ EmailToken : "is sent"
  User }o--o{ Board : "is a member of"
  Board ||--o{ Task : holds
  Board ||--o{ ActivityEvent : "has history"
  User |o--o{ Task : "is assigned"
  User ||--o{ Repository : connects
  User ||--o{ RepoIndex : indexes
  RepoIndex ||--o{ Chunk : "is split into"
  RepoIndex ||--o{ Analysis : "is analysed by"
  RepoIndex ||--o{ Conversation : "is asked about in"
  RepoIndex ||--o{ JobRun : "is built by"
  User ||--o{ Review : requests
  User ||--o{ Notification : receives
  User ||--o{ AiUsage : "spends"
```

| Collection | What one record is | Notable fields |
| --- | --- | --- |
| `users` | An account | `password` (bcrypt, never returned by default), `tokenVersion`, `emailVerified`, encrypted `github` tokens, `mutedNotifications` |
| `sessions` | A signed-in device | Hashes of the current and previous refresh token |
| `emailtokens` | A pending reset or confirmation link | Hash of the token, `purpose` |
| `boards` | A project and its task board | `description`, linked `repositories`, `ownerId`, `memberIds`, `viewerIds`, invite |
| `activityevents` | Something that happened to a project and cannot be read back later | `type`, `actorId`, `subject` |
| `tasks` | A card | `status`, `priority`, `order`, `assigneeId`, `dueDate` (a calendar day as text), `completedAt` |
| `repositories` | A connected GitHub repository | Details from the last sync |
| `repoindexes` | The search index of one repository | `status`, `progress`, `commitSha`, `isPrivate`, `generation`, `writing` |
| `chunks` | A piece of a source file | `content`, `embedding`, `hash`, `blob` |
| `analyses` | A generated document or issue analysis | `kind`, `sources` |
| `conversations` | Questions and answers about one repository | `exchanges` (at most 50), each with the evidence shown |
| `reviews` | A pull request or diff review | `findings`, parsed `files` |
| `jobruns` | One indexing run | `status`, `attempts`, `durationMs`, `log` (last 100 lines) |
| `notifications` | A message to one user | `readAt` |
| `aiusages` | One model call | tokens, latency, success |

All collections carry `createdAt` and `updatedAt`, except `chunks` and `aiusages`.

## Indexes

| Collection | Index | Serves |
| --- | --- | --- |
| users | `email` (unique), `github.id` (unique, sparse) | Sign-in |
| sessions, emailtokens | `userId` | Listing and ending them |
| emailtokens | `tokenHash` (unique) | Using a link |
| boards | `memberIds`; `ownerId`; `inviteCode` (unique) | Listing, limits and account deletion, joining |
| tasks | `boardId, status, order` | A board's columns |
| activityevents | `boardId, createdAt` | A project's history |
| repositories, repoindexes | `userId, owner, repo` (unique) | Lists; one per repository per person |
| chunks | `indexId`; `hash` | Loading a repository; reusing embeddings |
| analyses, reviews, jobruns, notifications | `userId, createdAt, _id` (newest first) | Paged lists without sorting in memory |
| analyses, jobruns, conversations | `indexId` | Removing a repository |
| conversations | `userId, createdAt, _id` | The paged history |
| aiusages | `userId, createdAt` | Insights |

`test/database.test.ts` asks MongoDB for the plan of the frequent queries and fails if one scans a whole
collection or sorts in memory.

Two rare operations scan on purpose, to avoid an index that would cost more than it saves: clearing a deleted
user's task assignments, and failing abandoned jobs when the server starts.

## Deletion and retention

- **Deleting an account** removes everything that is the person's. A board other people use passes to one of them.
- **Deleting an index** removes its chunks, analyses, conversations and job history.
- **Automatic expiry:** sessions and email links at their end; job runs and notifications after 30 days;
  AI usage and project history after 90; demo accounts and their boards, tasks, repositories and analyses after 24 hours.
  A demo's job runs, notifications and usage rows age out on the longer schedules.

## Consistency

No multi-document transactions are used, so a standalone MongoDB is enough.

- Unique indexes settle races to create the same thing.
- Starting an indexing job claims the index in one conditional update, so simultaneous requests start one job.
- Cancelling raises the index's `generation`. A worker saves only under the generation it started with, so a
  cancelled run cannot overwrite a newer one. `writing` marks the moment chunks are being replaced, when
  cancelling is refused.
- Multi-step deletions remove the parent last and can be run again if interrupted.
- Limits such as tasks per board are checked before writing and can be exceeded slightly by simultaneous
  requests. Two cards added at once may share a position; creation time then orders them.

## Migrations

`npm run migrate -w apps/backend` shows pending changes without writing. Add `-- --apply` to make them, after
backing up the database.

- `001-legacy-tasks` moves tasks from the first version of the app onto their creator's board.
- Indexes are created when the API starts. Databases used before the paged lists also keep the older
  `userId_1_createdAt_-1` indexes; they are redundant and can be dropped by hand.
- `isPrivate` and `emailVerified` default to false. A private repository indexed before `isPrivate` existed
  should be indexed again so that access is checked.

## Deliberately not modelled

A separate project record (a board is the project), per-task history and a server-side theme preference (it is
stored in the browser). None is needed by a current feature.

Search matches names with a case-insensitive pattern, after narrowing to the person's own records. That reads
every one of their records, which is fine at the current limits and would need a text or search index beyond them.
