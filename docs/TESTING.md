# Testing

| Command | What it does | Needs |
| --- | --- | --- |
| `npm run lint` | Type-checks both apps and runs ESLint on the web app | |
| `npm test` | API, socket and job tests | MongoDB |
| `npm run build` | Production builds | Network, for Google Fonts |
| `npm run e2e` | Browser checks against running apps | Both apps, Edge or Chrome, GitHub and Gemini |
| `npm run eval` | Retrieval quality | `GEMINI_API_KEY` |

## API tests

Each file starts the real app on a database of its own (`devplatform_test_*`, dropped afterwards) and refuses to
run against a database without `test` in its name. **GitHub, Gemini and email are stand-ins here**, so these
tests prove the app's behaviour and not that the outside services accept its requests.

- `TEST_MONGODB_URI` overrides `mongodb://127.0.0.1:27017/devplatform_test`.
- `TEST_REDIS_URL` also runs the queue, rate-limit and relay tests against a real Redis. Without it they are
  skipped, and the summary says so.

## Browser checks

These drive a real browser against running apps and **use the real GitHub and Gemini APIs**. Without a working
`GITHUB_TOKEN` GitHub allows 60 requests an hour, which one full run can use up; the checks that index or browse
a repository then fail until the hour ends.

```bash
WEB=http://localhost:3000 npm run e2e              # everything
WEB=http://localhost:3000 npm run e2e -- boards    # one file from e2e/
```

- `paging` writes rows directly, so set `E2E_MONGODB_URI` to the database the API under test uses.
- `recovery` reads the emailed link from the API's output, so set `API_LOG` to that file, and run the API
  without `RESEND_API_KEY`.
- Run them against a throwaway database: they create accounts and data.

Screenshots are written to `e2e/shots/`.

## Not covered by any automated test

Live GitHub sign-in, repositories from a connected account, webhook deliveries from GitHub, real email delivery,
container builds and a deployed environment.
