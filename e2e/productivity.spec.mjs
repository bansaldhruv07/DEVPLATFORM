/** Due dates, finding tasks, assigned work, search and notification choices. */
import { expect, goTo, register } from './harness.mjs';

export default async function productivity({ newUser, step, shot }) {
  const owner = await newUser('planner');
  const mate = await newUser('teammate');
  const a = owner.page;
  const b = mate.page;
  const todo = a.getByRole('region', { name: 'To do' });
  const card = (name) => todo.getByRole('button', { name });
  let invite;

  const addTask = async (title) => {
    await todo.getByRole('button', { name: 'Add task' }).click();
    await a.getByLabel('New task in To do').fill(title);
    await a.keyboard.press('Enter');
    await a.keyboard.press('Escape');
    await card(new RegExp(title)).waitFor();
  };

  await step('a task takes a due date and shows when it is late', a, async () => {
    await register(a, 'Ada Lovelace');
    await goTo(a, 'Board');
    await a.getByText('Live', { exact: true }).waitFor();
    await addTask('Reconcile the ledger');
    await addTask('Draft the runbook');

    await card(/Reconcile the ledger/).click();
    const editor = a.getByRole('dialog', { name: 'Task' });
    await editor.getByLabel('Due date').fill('2020-01-15');
    await editor.getByRole('button', { name: 'Save changes' }).click();
    await card(/Overdue, was due Jan 15, 2020/).waitFor();
  });

  await step('the board can be searched, filtered and sorted', a, async () => {
    const filters = a.getByRole('search', { name: 'Find tasks' });
    await filters.getByLabel('Search this board').fill('runbook');
    await card(/Reconcile the ledger/).waitFor({ state: 'detached' });
    await filters.getByText('1 of 2 shown').waitFor();
    await filters.getByRole('button', { name: 'Clear' }).click();

    await filters.getByLabel('Due date filter').selectOption('overdue');
    await card(/Draft the runbook/).waitFor({ state: 'detached' });
    await card(/Reconcile the ledger/).waitFor();
    await filters.getByRole('button', { name: 'Clear' }).click();

    await filters.getByLabel('Sort cards').selectOption('due');
    const first = await todo.getByRole('listitem').first().innerText();
    expect(first.includes('Reconcile'), `the dated task is not first: ${first}`);
    await shot(a, 'board-filtered');
    await filters.getByRole('button', { name: 'Clear' }).click();
  });

  await step('an assigned task reaches the teammate’s bell and overview', b, async () => {
    await a.getByRole('button', { name: 'Share' }).click();
    await a.getByRole('dialog', { name: 'Share board' }).getByRole('button', { name: /new link|Create link/ }).click();
    await a.getByText(/Invite link copied/).waitFor();
    invite = await a.evaluate(() => navigator.clipboard.readText());
    await a.keyboard.press('Escape');

    await register(b, 'Grace Hopper');
    await b.goto(invite, { waitUntil: 'networkidle' });
    await b.getByText('Reconcile the ledger').waitFor();

    await a.reload({ waitUntil: 'networkidle' });
    await card(/Reconcile the ledger/).click();
    const editor = a.getByRole('dialog', { name: 'Task' });
    await editor.getByLabel('Assignee').selectOption({ label: 'Grace Hopper' });
    await editor.getByRole('button', { name: 'Save changes' }).click();

    await b.getByRole('button', { name: 'Notifications, 1 unread' }).click();
    await b.getByRole('dialog', { name: 'Notifications' }).getByText('Ada Lovelace assigned you a task').click();
    await b.getByRole('dialog', { name: 'Task' }).getByLabel('Title').waitFor();
    await b.keyboard.press('Escape');

    await goTo(b, 'Overview');
    const mine = b.getByRole('region', { name: 'Assigned to you' });
    await mine.getByText('Reconcile the ledger').waitFor();
    await mine.getByText(/overdue since/).waitFor();
    await shot(b, 'overview-assigned');
  });

  await step('search finds work from the palette and on its own page', a, async () => {
    await a.keyboard.press('Control+k');
    const palette = a.getByRole('dialog', { name: 'Jump to' });
    await palette.getByLabel('Search pages and actions').fill('ledger');
    await palette.getByRole('option', { name: /Tasks: Reconcile the ledger/ }).click();
    await a.getByRole('dialog', { name: 'Task' }).getByLabel('Title').waitFor();
    await a.keyboard.press('Escape');

    await a.keyboard.press('Control+k');
    await palette.getByLabel('Search pages and actions').fill('runbook');
    await palette.getByRole('option', { name: /Search everything/ }).click();
    await a.waitForURL('**/dashboard/search?q=runbook');
    await a.getByRole('region', { name: 'Tasks' }).getByText('Draft the runbook').waitFor();
    await shot(a, 'search');

    await a.getByLabel('Search everything').fill('zzzz-nothing');
    await a.getByRole('button', { name: 'Search', exact: true }).click();
    await a.getByText('Nothing found').waitFor();
  });

  await step('a kind of notification can be turned off', b, async () => {
    await goTo(b, 'Settings');
    const choice = b.getByRole('checkbox', { name: 'Someone assigned you a task' });
    await choice.click();
    await b.waitForTimeout(800);
    await b.reload({ waitUntil: 'networkidle' });
    await choice.waitFor();
    expect(!(await choice.isChecked()), 'the choice was not saved');
    await shot(b, 'settings-notifications');
  });

  await owner.context.close();
  await mate.context.close();
}
