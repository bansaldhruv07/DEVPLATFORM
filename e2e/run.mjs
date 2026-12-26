/** Runs the browser checks. Pass names to run some of them: `npm run e2e -- auth boards`. */
import { createSuite } from './harness.mjs';

const ALL = ['auth', 'recovery', 'paging', 'boards', 'projects', 'repositories', 'intelligence', 'conversations', 'jobs', 'productivity', 'dashboard', 'settings', 'navigation', 'journey'];
const chosen = process.argv.slice(2).length ? process.argv.slice(2) : ALL;

const suite = await createSuite();
for (const name of chosen) {
  const { default: run } = await import(`./${name}.spec.mjs`);
  await run(suite);
}
await suite.finish();
