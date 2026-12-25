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
    await a.getByRole('button', { name: 'Invite' }).click();
    await a.getByText(/Invite link copied/).waitFor();
    const link = await a.evaluate(() => navigator.clipboard.readText());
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
    // Change the role through the API, as the owner.
    const api = await a.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/api/v1/boards/')));
    const origin = new URL(api).origin;
    const session = await (await a.request.post(new URL('/api/v1/auth/refresh', a.url()).href)).json();
    const headers = { Authorization: `Bearer ${session.data.accessToken}` };
    const boardId = (await (await a.request.get(`${origin}/api/v1/boards`, { headers })).json()).data[0].id;
    const members = (await (await a.request.get(`${origin}/api/v1/boards/${boardId}`, { headers })).json()).data.members;
    const guestId = members.find((m) => m.name === 'Grace Hopper').userId;
    const changed = await a.request.patch(`${origin}/api/v1/boards/${boardId}/members/${guestId}`, {
      headers,
      data: { role: 'viewer' },
    });
    expect(changed.ok(), 'role change failed');

    await b.getByText('You can view this board.').waitFor({ timeout: 8000 });
    expect((await b.getByRole('button', { name: 'Add task' }).count()) === 0, 'viewer still sees Add task');
    expect((await b.getByRole('button', { name: 'Invite' }).count()) === 0, 'viewer sees Invite');
    await b.getByText('Added by the guest').click();
    await b.getByRole('dialog', { name: 'Task' }).waitFor();
    expect((await b.getByRole('button', { name: 'Save changes' }).count()) === 0, 'viewer can edit a task');
    await shot(b, 'board-viewer');
    await b.keyboard.press('Escape');
  });

  await owner.context.close();
  await guest.context.close();
}
