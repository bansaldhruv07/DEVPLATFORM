/**
 * One person's whole path through the product, in order. Nothing is stubbed: it uses
 * the real GitHub and Gemini APIs.
 */
import { expect, goTo, register, WEB } from './harness.mjs';

export default async function journey({ newUser, step, shot }) {
  const user = await newUser('journey');
  const page = user.page;
  const repository = 'sindresorhus/p-limit';
  let account;

  const signOut = async () => {
    await page.getByRole('button', { name: 'Your account' }).click();
    await page.getByRole('menu').getByRole('menuitem', { name: 'Log out' }).click();
    await page.waitForURL(`${WEB}/`);
  };

  await step('register, sign out and sign back in', page, async () => {
    account = await register(page, 'Katherine Johnson');
    await signOut();
    await page.goto(`${WEB}/login`, { waitUntil: 'networkidle' });
    await page.getByLabel('Email').fill(account.email);
    await page.getByLabel('Password').fill(account.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('heading', { name: 'Hello, Katherine' }).waitFor();
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: 'Hello, Katherine' }).waitFor();
  });

  await step('create and edit a project', page, async () => {
    await goTo(page, 'Projects');
    await page.getByRole('button', { name: 'New project' }).click();
    const dialog = page.getByRole('dialog', { name: 'New project' });
    await dialog.getByLabel('Name').fill('Orbit');
    await dialog.getByRole('button', { name: 'Create project' }).click();
    const settings = page.getByRole('region', { name: 'Project settings' });
    await settings.getByLabel('Name').fill('Orbit calculations');
    await settings.getByRole('button', { name: 'Save changes' }).click();
    await page.getByRole('heading', { name: 'Orbit calculations' }).waitFor();
  });

  await step('connect and browse a repository', page, async () => {
    await goTo(page, 'Repositories');
    await page.getByLabel('Repository to connect').fill(repository);
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await page.getByRole('link', { name: /sindresorhus\/\s*p-limit/ }).first().click();
    await page.getByRole('button', { name: 'index.js', exact: true }).click();
    await page.getByText('yocto-queue').first().waitFor();
  });

  await step('index it in the background, watching progress arrive', page, async () => {
    await page.getByRole('button', { name: /Index and ask|Ask about it/ }).click();
    await page.getByText(/\d+ files · \d+ chunks/).waitFor({ timeout: 150_000 });
    await goTo(page, 'Jobs');
    const row = page.getByRole('list', { name: 'Job history' }).getByRole('listitem').filter({ hasText: repository });
    await row.getByText('succeeded', { exact: true }).waitFor({ timeout: 60_000 });
    await page.getByRole('button', { name: /Notifications, \d+ unread/ }).click();
    await page.getByRole('dialog', { name: 'Notifications' }).getByText(`${repository} is ready`).waitFor();
    await page.keyboard.press('Escape');
  });

  await step('ask a question about the code', page, async () => {
    await goTo(page, 'Ask codebase');
    await page.getByLabel('Your question').fill('What does clearQueue do?');
    await page.getByRole('button', { name: 'Send question' }).click();
    await page.getByRole('button', { name: /sources$/ }).waitFor({ timeout: 90_000 });
    await shot(page, 'journey-ask');
  });

  await step('have some code explained', page, async () => {
    await goTo(page, 'Explain & debug');
    await page.getByRole('button', { name: 'Load example' }).click();
    await page.getByRole('button', { name: 'Explain this code' }).click();
    const answer = page.getByRole('region', { name: 'Answer' });
    await answer.getByRole('button', { name: /copy/i }).first().waitFor({ timeout: 90_000 });
    expect((await answer.innerText()).length > 100, 'the explanation is empty');
  });

  await step('review a change and put a finding on the board', page, async () => {
    await goTo(page, 'PR review');
    await page.getByRole('button', { name: 'Load a flawed sample' }).click();
    await page.getByRole('button', { name: 'Review', exact: true }).click();
    const findings = page.getByRole('region', { name: 'Findings' });
    await findings.waitFor({ timeout: 90_000 });
    await findings.getByRole('button', { name: /board/i }).first().click();
    await page.getByText(/Added \d+ task/).waitFor();
    await shot(page, 'journey-review');
  });

  await step('work the task: due date and done', page, async () => {
    await goTo(page, 'Board');
    await page.getByText('Live', { exact: true }).waitFor();
    const todo = page.getByRole('region', { name: 'To do' });
    await todo.getByRole('listitem').first().getByRole('button').click();
    const editor = page.getByRole('dialog', { name: 'Task' });
    await editor.getByLabel('Due date').fill('2030-01-01');
    await editor.getByLabel('Status').selectOption('done');
    await editor.getByRole('button', { name: 'Save changes' }).click();
    await page.getByRole('region', { name: 'Done' }).getByRole('listitem').first().waitFor();
  });

  await step('change a setting and sign out', page, async () => {
    await goTo(page, 'Settings');
    const profile = page.getByRole('region', { name: 'Profile' });
    await profile.getByLabel('Name').fill('Katherine G. Johnson');
    await profile.getByRole('button', { name: 'Save name' }).click();
    await page.getByText('Name saved.').waitFor();
    await signOut();
    await page.goto(`${WEB}/dashboard`);
    await page.waitForURL('**/login**');
  });

  await user.context.close();
}
