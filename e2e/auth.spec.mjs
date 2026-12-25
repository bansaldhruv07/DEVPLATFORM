import { expect, startDemo, WEB } from './harness.mjs';

export default async function auth({ newUser, step }) {
  const { context, page } = await newUser('auth');
  const cookie = async () => (await context.cookies()).find((c) => c.name === 'dp_refresh');

  await step('demo sign-in', page, async () => {
    await startDemo(page);
    const c = await cookie();
    expect(c?.httpOnly && c.sameSite === 'Lax', 'refresh cookie must be HttpOnly and Lax');
    const stored = await page.evaluate(() => JSON.stringify(localStorage));
    expect(!stored.includes('eyJ'), 'a token was written to localStorage');
  });

  await step('reload rotates the refresh cookie', page, async () => {
    const before = (await cookie()).value;
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: /Hello/ }).waitFor();
    expect((await cookie()).value !== before, 'cookie did not change');
  });

  await step('two tabs reloading together stay signed in', page, async () => {
    const other = await context.newPage();
    await other.goto(`${WEB}/dashboard`, { waitUntil: 'networkidle' });
    await Promise.all([page.reload({ waitUntil: 'networkidle' }), other.reload({ waitUntil: 'networkidle' })]);
    await other.getByRole('heading', { name: /Hello/ }).waitFor();
    await other.close();
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('heading', { name: /Hello/ }).waitFor();
  });

  await step('sign out ends the session', page, async () => {
    const stolen = (await cookie()).value;
    await page.getByRole('button', { name: 'Sign out' }).first().click();
    await page.waitForURL(`${WEB}/`);
    await context.addCookies([{ name: 'dp_refresh', value: stolen, domain: new URL(WEB).hostname, path: '/api/v1/auth' }]);
    await page.goto(`${WEB}/dashboard`);
    await page.waitForURL('**/login**');
  });

  await context.close();
}
