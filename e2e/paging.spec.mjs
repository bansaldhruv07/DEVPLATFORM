/**
 * Older records and the job filter. Needs more records than a page holds, so it writes
 * them straight into the database: point E2E_MONGODB_URI at the one the test API uses.
 */
import { createRequire } from 'node:module';
import { expect, register, WEB } from './harness.mjs';

const { MongoClient, ObjectId } = createRequire(import.meta.url)('mongodb');

const seed = async (uri, email) => {
  const client = await MongoClient.connect(uri);
  try {
    const db = client.db();
    // Refuse to write fake records into anything but a test database.
    if (!/e2e|test/.test(db.databaseName)) throw new Error(`${db.databaseName} is not a test database`);
    const { _id: userId } = await db.collection('users').findOne({ email });
    const at = (i) => ({ userId, createdAt: new Date(Date.now() - i * 60_000), updatedAt: new Date() });
    const many = (count, make) => Array.from({ length: count }, (_, i) => ({ ...at(i), ...make(i) }));

    await db.collection('reviews').insertMany(many(45, (i) => ({
      title: `Review ${i + 1}`, verdict: 'comment', summary: 'Seeded', findings: [], files: [], stats: {},
    })));
    await db.collection('repoindexes').insertOne({
      ...at(0), owner: 'seeded', repo: 'project', status: 'ready', mode: 'keyword', fileCount: 1, chunkCount: 1,
    });
    await db.collection('analyses').insertMany(many(35, (i) => ({
      indexId: new ObjectId(), repository: 'seeded/project', kind: 'readme', title: `Analysis ${i + 1}`, sources: [],
    })));
    await db.collection('jobruns').insertMany(many(55, (i) => ({
      indexId: new ObjectId(), repository: `seeded/repo-${i + 1}`, maxAttempts: 3, attempts: 1,
      status: i >= 53 ? 'failed' : 'succeeded', durationMs: 1000, log: [],
    })));
  } finally {
    await client.close();
  }
};

export default async function paging({ newUser, step, shot }) {
  if (!process.env.E2E_MONGODB_URI) {
    console.log('SKIP paging: set E2E_MONGODB_URI to the test API database');
    return;
  }

  const user = await newUser('paging');
  const page = user.page;
  const { email } = await register(page, 'Barbara Liskov');
  await seed(process.env.E2E_MONGODB_URI, email);
  const older = () => page.getByRole('button', { name: 'Load older' });

  /** Count the rows, then keep asking for older ones until there are none. */
  const walk = async (rows, expected) => {
    for (const [index, count] of expected.entries()) {
      await rows.nth(count - 1).waitFor();
      expect((await rows.count()) === count, `${await rows.count()} rows, expected ${count}`);
      if (index < expected.length - 1) await older().click();
    }
    await older().waitFor({ state: 'detached' });
  };

  await step('older reviews can be loaded', page, async () => {
    await page.goto(`${WEB}/dashboard/review`, { waitUntil: 'networkidle' });
    await walk(page.getByRole('region', { name: 'Past reviews' }).getByRole('listitem'), [20, 40, 45]);
  });

  await step('older analyses can be loaded', page, async () => {
    await page.goto(`${WEB}/dashboard/analyses`, { waitUntil: 'networkidle' });
    await walk(page.getByRole('region', { name: 'Saved analyses' }).getByRole('listitem'), [30, 35]);
  });

  await step('jobs are counted in full, filtered and paged', page, async () => {
    await page.goto(`${WEB}/dashboard/jobs`, { waitUntil: 'networkidle' });
    const rows = page.getByRole('list', { name: 'Job history' }).locator(':scope > li');
    await walk(rows, [50, 55]);
    await page.getByRole('button', { name: 'Failed', exact: true }).or(page.getByRole('radio', { name: 'Failed' })).click();
    await walk(rows, [2]);
    await shot(page, 'jobs-failed');
    await page.getByRole('button', { name: 'Succeeded', exact: true }).or(page.getByRole('radio', { name: 'Succeeded' })).click();
    await walk(rows, [50, 53]);
  });

  await user.context.close();
}
