/** Creating, finding, linking, editing and deleting a project. Uses the real GitHub API. */
import { expect, goTo, register, WEB } from './harness.mjs';

export default async function projects({ newUser, step, shot }) {
  const user = await newUser('projects');
  const page = user.page;
  await register(page, 'Barbara Liskov');

  await step('create a project and see its page', page, async () => {
    await goTo(page, 'Projects');
    await page.getByRole('button', { name: 'New project' }).click();
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await dialog.getByLabel('Name').fill('Payments rewrite');
    await dialog.getByLabel('Description').fill('Move billing to the new service');
    await dialog.getByRole('button', { name: 'Create project' }).click();
    await page.getByRole('heading', { name: 'Payments rewrite' }).waitFor();
    await page.getByText('You created the project “Payments rewrite”').waitFor();
    await page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Projects' }).waitFor();
  });

  await step('link a connected repository', page, async () => {
    const url = page.url();
    await goTo(page, 'Repositories');
    await page.getByLabel('Repository to connect').fill('sindresorhus/p-limit');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByRole('link', { name: /sindresorhus\/\s*p-limit/ }).first().waitFor();
    await page.goto(url, { waitUntil: 'networkidle' });
    const card = page.getByRole('region', { name: 'Repositories' });
    await card.getByLabel('Repository to link').selectOption({ label: 'sindresorhus/p-limit' });
    await card.getByRole('button', { name: 'Link', exact: true }).click();
    await card.getByRole('link', { name: 'sindresorhus/p-limit' }).waitFor();
    await page.getByText('You linked sindresorhus/p-limit').waitFor();
  });

  await step('edit, then find it by searching', page, async () => {
    const settings = page.getByRole('region', { name: 'Project settings' });
    await settings.getByLabel('Name').fill('Payments v2');
    await settings.getByRole('button', { name: 'Save changes' }).click();
    await page.getByRole('heading', { name: 'Payments v2' }).waitFor();
    await page.waitForTimeout(900);
    await shot(page, 'project', { fullPage: true });
    await goTo(page, 'Projects');
    await page.getByLabel('Search projects').fill('billing');
    await page.getByRole('link', { name: /Payments v2/ }).waitFor();
    expect((await page.getByRole('link', { name: /My board/ }).count()) === 0, 'search did not filter');
    await page.getByLabel('Search projects').fill('nothing like this');
    await page.getByText('No project matches').waitFor();
    await page.getByLabel('Search projects').fill('');
    await page.waitForTimeout(600);
    await shot(page, 'projects');
  });

  await step('the profile menu works from the keyboard', page, async () => {
    await page.getByRole('button', { name: 'Your account' }).click();
    const menu = page.getByRole('menu', { name: 'Your account' });
    await menu.getByRole('menuitem', { name: 'Settings' }).waitFor();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Your account' }).click();
    await page.keyboard.press('Escape');
    expect((await page.getByRole('menu').count()) === 0, 'Escape did not close the menu');
  });

  await step('delete the project, after confirming', page, async () => {
    await page.getByRole('link', { name: /Payments v2/ }).click();
    const settings = page.getByRole('region', { name: 'Project settings' });
    await settings.getByRole('button', { name: 'Delete project', exact: true }).click();
    await settings.getByRole('button', { name: /and its tasks/ }).click();
    await page.waitForURL('**/dashboard/projects');
    await page.getByRole('link', { name: /My board/ }).waitFor();
    expect((await page.getByRole('link', { name: /Payments v2/ }).count()) === 0, 'still listed');
  });

  await step('the projects screens fit a phone', page, async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('link', { name: /My board/ }).click();
    await page.getByRole('heading', { name: 'My board' }).waitFor();
    await page.waitForTimeout(700);
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(extra <= 1, `project page scrolls sideways by ${extra}px`);
    await page.goto(`${WEB}/dashboard/projects`, { waitUntil: 'networkidle' });
  });

  await user.context.close();
}
