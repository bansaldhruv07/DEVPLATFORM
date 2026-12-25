/** A new account's overview fills with real activity. Uses the real GitHub and Gemini APIs. */
import { expect, goTo, register, WEB } from './harness.mjs';

export default async function dashboard({ newUser, step, shot }) {
  const user = await newUser('dashboard');
  const page = user.page;
  await register(page, 'Katherine Johnson');
  const feed = page.getByRole('region', { name: 'Activity' });

  await step('a new account starts with nothing, and says so', page, async () => {
    await feed.getByText('Nothing yet.').waitFor();
    await page.getByText('No jobs have run yet.').waitFor();
    await page.getByText('Connect a repository to see its commits here.').waitFor();
  });

  await step('the first actions appear in the feed and panels', page, async () => {
    await goTo(page, 'Repositories');
    await page.getByLabel('Repository to connect').fill('sindresorhus/p-limit');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByRole('link', { name: /sindresorhus\/\s*p-limit/ }).first().click();
    await page.getByRole('button', { name: /Index and ask|Ask about it/ }).click();
    await page.getByText(/\d+ files · \d+ chunks/).waitFor({ timeout: 150_000 });

    await goTo(page, 'Board');
    const todo = page.getByRole('region', { name: 'To do' });
    await todo.getByRole('button', { name: 'Add task' }).click();
    await page.getByLabel('New task in To do').fill('Read the source');
    await page.keyboard.press('Enter');
    await todo.getByRole('button', { name: /Read the source/ }).waitFor();

    await goTo(page, 'Overview');
    await feed.getByText('Connected sindresorhus/p-limit').waitFor();
    await feed.getByText('Indexed sindresorhus/p-limit').waitFor();
    await feed.getByText('You added “Read the source”').waitFor();
    const commits = page.getByRole('region', { name: 'Latest commits' }).getByRole('listitem');
    await commits.first().waitFor();
    expect((await commits.count()) === 6, `${await commits.count()} commits listed`);
    await page.getByRole('region', { name: 'Background jobs' }).getByText('Median duration').waitFor();
    await page.waitForTimeout(1200);
    await shot(page, 'overview', { fullPage: true });
  });

  await step('a saved analysis opens from the overview', page, async () => {
    await goTo(page, 'Analyses');
    await page.getByRole('button', { name: 'Write it' }).click();
    await page.getByRole('button', { name: '.md' }).waitFor({ timeout: 90_000 });
    await goTo(page, 'Overview');
    await page.getByRole('region', { name: 'Recent analyses' }).getByRole('link', { name: /Architecture overview/ }).click();
    await page.waitForURL('**/dashboard/analyses?open=**');
    await page.getByRole('button', { name: '.md' }).waitFor();
  });

  await step('the overview fits a phone', page, async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${WEB}/dashboard`, { waitUntil: 'networkidle' });
    await feed.getByText('You added “Read the source”').waitFor();
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(extra <= 1, `scrolls sideways by ${extra}px`);
  });

  await user.context.close();
}
