# Security

What protects the app, what was checked, and what is still open. No penetration test or third-party review has
been done.

## Sign-in and sessions

- Passwords are stored as bcrypt hashes. A new password is 8 characters or more and at most 72 bytes.
- The access token lasts 15 minutes and is held in memory by the web app, not in browser storage.
- The refresh token is an `HttpOnly`, `SameSite=Lax` cookie (and `Secure` in production), scoped to
  `/api/v1/auth`. The database keeps only its hash. Each use replaces it, and presenting a replaced token after
  a short grace period ends the session.
- Sign-in is limited per address and account, and again per account alone. A wrong address and a wrong password
  get the same answer.

## Access control

- Every record is loaded together with its owner or board membership. A stranger gets "not found", so ids
  cannot be probed.
- Projects have owners, editors and viewers. Live rooms check the same membership.
- A copy of a private repository (an index, its conversations and saved analyses) is served only after
  checking, at most a minute old, that the person can still read it on GitHub.
- A private repository cannot be linked to a shared project or reviewed as a pull request.

## Input and output

- Request bodies and queries are validated with zod; unknown fields are rejected or dropped.
- Query strings are parsed flat, so an operator object cannot be smuggled into a database query. Search text
  is escaped before it becomes a pattern.
- Only validated owner, repository and path values are placed into GitHub request URLs, and the host is fixed.
- Markdown from the model or a repository is rendered without raw HTML or images.
- CORS allows exactly the origins in `CLIENT_URL`. Signed-in actions need a bearer token, which another site
  cannot supply. Refresh and sign-out rely on the cookie, which `SameSite=Lax` keeps other sites from sending.
- The API sends Helmet's headers. The web app forbids framing and plugins.

## Repository content and AI

- Repository code is read as text and never run.
- Files that usually hold secrets are skipped, and recognisable keys, tokens, private keys and connection
  passwords are removed before text is stored or sent to the model. Pattern matching cannot find every secret.
- Code is sent to Google's Gemini API to be embedded and analysed. Do not index what may not leave your machine.
- Model output is treated as text. Files it names are kept only if they were actually retrieved.

## Secrets

- GitHub tokens are encrypted with AES-256-GCM under `TOKEN_ENCRYPTION_KEY`.
- Webhooks are accepted only with a valid HMAC signature, and each delivery is processed once.
- Request logs record the path without its query string. No tracked file or commit matched the patterns for
  common API keys (the only matches are made-up values in the redaction test).

## Open items

- **Dependencies:** `npm audit` reports 3 moderate advisories in production, all inside BullMQ 5 (`cron-parser`
  and `semver`). Both need attacker-chosen cron or version strings, which this app never passes. Clearing them
  means moving to BullMQ 6. Development tools add 2 more (through `nodemon`).
- The web app has no `script-src` policy, which would need a nonce on every request.
- There is no two-step sign-in, and no request limit that covers every route at once.
- Demo accounts are open to anyone. They are limited per address and by a shared daily AI allowance.
- Live GitHub sign-in and webhook deliveries have only been tested against stand-ins.

To report a problem, open a private security advisory on the repository.
