import { expect, goTo, register, startDemo } from './harness.mjs';

export default async function boards({ newUser, step, shot }) {
  const owner = await newUser('owner');
  const guest = await newUser('guest', { width: 1280, height: 800 });
  const a = owner.page;
  const b = guest.page;

  await step('owner adds and moves a task', a, async () => {
    await startDemo(a);
    await goTo(a, 'Board');
    await a.getByText('Live', { exact: true }).waitFor();
    const todo = a.getByRole('region', { name: 'To do' });
    await todo.getByRole('button', { name: 'Add task' }).click();
    await a.getByLabel('New task in To do').fill('Write the release notes');
    await a.keyboard.press('Enter');
    await a.keyboard.press('Escape');

    const card = todo.getByRole('button', { name: /Write the release notes/ });
    await card.focus();
    await a.keyboard.press('Space');
    await a.waitForTimeout(250);
    await a.keyboard.press('ArrowRight');
    await a.waitForTimeout(400);
    await a.keyboard.press('Space');
    await a.getByRole('region', { name: 'In progress' }).getByText('Write the release notes').waitFor();
  });

  await step('invited editor sees live changes and presence', b, async () => {
    await a.getByRole('button', { name: 'Share' }).click();
    const share = a.getByRole('dialog', { name: 'Share board' });
    await share.getByRole('button', { name: /new link|Create link/ }).click();
    await a.getByText(/Invite link copied/).waitFor();
    const link = await a.evaluate(() => navigator.clipboard.readText());
    await a.keyboard.press('Escape');
    await register(b, 'Grace Hopper');
    await b.goto(link, { waitUntil: 'networkidle' });
    await b.getByRole('heading', { name: 'Launch sprint' }).waitFor();
    await a.getByTitle('Grace Hopper').waitFor();

    const todo = b.getByRole('region', { name: 'To do' });
    await todo.getByRole('button', { name: 'Add task' }).click();
    await b.getByLabel('New task in To do').fill('Added by the guest');
    await b.keyboard.press('Enter');
    await a.getByText('Added by the guest').waitFor({ timeout: 8000 });
    await shot(a, 'board-live');
  });

  await step('a viewer cannot change the board', b, async () => {
    await a.getByRole('button', { name: 'Share' }).click();
    await a.getByRole('dialog', { name: 'Share board' }).getByLabel('Role of Grace Hopper').selectOption('viewer');
    await a.getByText('Role updated.').waitFor();
    // The list must show the new role once it refreshes, not snap back to the old one.
    const role = a.getByRole('dialog', { name: 'Share board' }).getByLabel('Role of Grace Hopper');
    await a.waitForTimeout(1200);
    expect((await role.inputValue()) === 'viewer', `list shows ${await role.inputValue()}`);
    await shot(a, 'board-share');
    await a.keyboard.press('Escape');

    await b.getByText('You can view this board.').waitFor({ timeout: 8000 });
    expect((await b.getByRole('button', { name: 'Add task' }).count()) === 0, 'viewer still sees Add task');
    expect((await b.getByRole('button', { name: 'Share' }).count()) === 0, 'viewer sees Share');
    await b.getByText('Added by the guest').click();
    await b.getByRole('dialog', { name: 'Task' }).waitFor();
    expect((await b.getByRole('button', { name: 'Save changes' }).count()) === 0, 'viewer can edit a task');
    await shot(b, 'board-viewer');
    await b.keyboard.press('Escape');
  });

  await step('a removed member loses access', b, async () => {
    await a.getByRole('button', { name: 'Share' }).click();
    await a.getByRole('dialog', { name: 'Share board' }).getByRole('button', { name: 'Remove Grace Hopper' }).click();
    await a.getByText('Grace Hopper was removed.').waitFor();
    await a.keyboard.press('Escape');
    await b.getByText('Board not found').waitFor({ timeout: 8000 });
  });

  await owner.context.close();
  await guest.context.close();
}
