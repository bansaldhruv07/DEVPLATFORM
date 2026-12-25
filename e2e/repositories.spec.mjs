/** Uses the real GitHub API with a small public repository. */
import { expect, goTo, startDemo } from './harness.mjs';

export default async function repositories({ newUser, step, shot }) {
  const user = await newUser('repositories');
  const page = user.page;
  await startDemo(page);

  await step('connect a public repository', page, async () => {
    await goTo(page, 'Repositories');
    await page.getByLabel('Repository to connect').fill('sindresorhus/p-limit');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByRole('link', { name: /p-limit/ }).first().waitFor();
  });

  await step('browse files', page, async () => {
    await page.getByRole('link', { name: /sindresorhus\/\s*p-limit/ }).first().click();
    await page.waitForURL('**/dashboard/repositories/*');
    await page.getByRole('button', { name: 'index.js', exact: true }).click();
    await page.getByText('yocto-queue').first().waitFor();
    await page.getByLabel('Find a file').fill('package');
    await page.getByRole('button', { name: 'package.json' }).click();
    await page.getByRole('heading', { name: 'package.json' }).waitFor();
    expect(page.url().includes('path=package.json'), 'address does not name the file');
    await page.getByLabel('Find a file').fill('');
    await page.getByRole('button', { name: 'index.js', exact: true }).click();
    await page.getByText('yocto-queue').first().waitFor();
    await shot(page, 'repository-files');
  });

  await step('read commits and the README', page, async () => {
    await page.getByRole('button', { name: 'Commits' }).click();
    await page.locator('ol li').first().waitFor();
    const commits = await page.locator('ol li').count();
    expect(commits > 5, `only ${commits} commits`);
    await page.getByRole('button', { name: 'README' }).click();
    await page.getByRole('heading', { name: 'p-limit' }).last().waitFor();
    return `${commits} commits`;
  });

  await step('sync, then index and ask', page, async () => {
    await page.getByRole('button', { name: 'Sync' }).click();
    await page.getByText(/^Synced/).waitFor();
    await page.getByRole('button', { name: /Index and ask|Ask about it/ }).click();
    await page.waitForURL('**/dashboard/ask?repo=**');
    await page.getByText(/\d+ files · \d+ chunks/).waitFor({ timeout: 150_000 });
  });

  await step('an unknown repository is refused', page, async () => {
    await goTo(page, 'Repositories');
    await page.getByLabel('Repository to connect').fill('sindresorhus/this-repository-does-not-exist-404');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByText(/Not found on GitHub/).waitFor();
  });

  await user.context.close();
}
