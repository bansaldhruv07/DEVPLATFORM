/** Uses the real GitHub and Gemini APIs on a small public repository. */
import { expect, goTo, startDemo } from './harness.mjs';

export default async function intelligence({ newUser, step, shot }) {
  const user = await newUser('intelligence');
  const page = user.page;
  await startDemo(page);

  await step('connect and index a repository', page, async () => {
    await goTo(page, 'Repositories');
    await page.getByLabel('Repository to connect').fill('sindresorhus/p-limit');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByRole('link', { name: /sindresorhus\/\s*p-limit/ }).first().click();
    await page.getByRole('button', { name: /Index and ask|Ask about it/ }).click();
    await page.getByText(/\d+ files · \d+ chunks/).waitFor({ timeout: 150_000 });
  });

  await step('ask about one file from the browser', page, async () => {
    await goTo(page, 'Repositories');
    await page.getByRole('link', { name: /sindresorhus\/\s*p-limit/ }).first().click();
    await page.getByRole('button', { name: 'index.js', exact: true }).click();
    await page.getByRole('link', { name: 'Ask about this file' }).click();
    await page.getByText('About index.js').waitFor();
    await page.getByLabel('Your question').fill('What does clearQueue do in this file?');
    await page.getByRole('button', { name: 'Send question' }).click();
    await page.getByRole('button', { name: /sources$/ }).waitFor({ timeout: 90_000 });
    const first = await page.getByRole('complementary', { name: 'Evidence' }).locator('li').first().innerText();
    expect(first.includes('index.js'), `first source is ${first.split('\n')[0]}`);
  });

  await step('write an architecture overview', page, async () => {
    await goTo(page, 'Analyses');
    await page.getByRole('button', { name: 'Write it' }).click();
    await page.getByRole('button', { name: '.md' }).waitFor({ timeout: 90_000 });
    await page.getByRole('region', { name: 'Saved analyses' }).getByText('Architecture overview').waitFor();
    await shot(page, 'analysis-document');
  });

  await step('analyse an issue and add it to the board', page, async () => {
    await page.getByRole('button', { name: 'Issue', exact: true }).click();
    await page.getByLabel('Issue link or description').fill(
      'Calling clearQueue leaves the promises of queued tasks pending for ever unless an option is set.'
    );
    await page.getByRole('button', { name: 'Analyse', exact: true }).click();
    await page.getByText('Most likely cause').waitFor({ timeout: 90_000 });
    await shot(page, 'analysis-issue', { fullPage: true });
    await page.getByRole('button', { name: 'Add as a task' }).click();
    await page.getByText(/Added 1 task/).waitFor();
  });

  await user.context.close();
}
