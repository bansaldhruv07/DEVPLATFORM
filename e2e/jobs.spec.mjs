/** Background jobs and notifications. Uses the real GitHub and Gemini APIs. */
import { expect, goTo, register } from './harness.mjs';

export default async function jobs({ newUser, step, shot }) {
  const user = await newUser('jobs');
  const page = user.page;
  await register(page, 'Ada Lovelace');

  const indexRepository = async (name) => {
    await goTo(page, 'Ask codebase');
    await page.getByLabel('Repository to index').fill(name);
    await page.getByRole('button', { name: 'Index repository' }).click();
  };
  const history = page.getByRole('list', { name: 'Job history' });

  await step('a job is tracked through to success and announced', page, async () => {
    await indexRepository('sindresorhus/p-limit');
    await goTo(page, 'Jobs');
    const row = history.getByRole('listitem').filter({ hasText: 'sindresorhus/p-limit' }).first();
    await row.getByText('succeeded', { exact: true }).waitFor({ timeout: 150_000 });
    await row.getByText('1 of 3').waitFor();
    await row.getByRole('button', { name: /sindresorhus\/p-limit/ }).click();
    await row.getByText(/Finished: \d+ files/).waitFor();
    await shot(page, 'jobs-success');
    await page.getByRole('button', { name: 'Notifications, 1 unread' }).waitFor();
  });

  await step('a failed job shows why and can be run again', page, async () => {
    await indexRepository('octocat/Hello-World');
    await goTo(page, 'Jobs');
    const rows = history.getByRole('listitem').filter({ hasText: /octocat\/Hello-World/i });
    await rows.first().getByText('failed', { exact: true }).waitFor({ timeout: 90_000 });
    await rows.first().getByRole('button', { name: /octocat\/Hello-World/i }).click();
    await rows.first().getByText(/No supported source files/).first().waitFor();
    await rows.first().getByRole('button', { name: 'Run again' }).click();
    await history.getByText(/Run again ·/).waitFor();
    await rows.first().getByText('failed', { exact: true }).waitFor({ timeout: 90_000 });
    expect((await history.getByRole('button', { name: 'Run again', exact: true }).count()) === 1, 'an older run can still be repeated');
    // The totals must agree with the list once the counters settle.
    await page.waitForTimeout(1500);
    const figure = async (label) =>
      (await page.getByText(label, { exact: true }).locator('xpath=following-sibling::p[1]').innerText()).trim();
    const totals = [await figure('Succeeded'), await figure('Failed'), await figure('Running now')];
    expect(totals.join() === '1,2,0', `totals were ${totals.join()}`);
    await shot(page, 'jobs-failed');
  });

  await step('the bell lists notifications and marks them read', page, async () => {
    await page.getByRole('button', { name: /Notifications, \d+ unread/ }).click();
    const panel = page.getByRole('dialog', { name: 'Notifications' });
    await panel.getByText('sindresorhus/p-limit is ready').waitFor();
    await page.waitForTimeout(700);
    const box = await panel.boundingBox();
    expect(box.height > 600, `the panel is only ${Math.round(box.height)}px tall`);
    await shot(page, 'notifications');
    await panel.getByRole('button', { name: 'Mark all as read' }).click();
    await page.keyboard.press('Escape');
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('button', { name: 'Notifications', exact: true }).waitFor();
  });

  await user.context.close();
}
