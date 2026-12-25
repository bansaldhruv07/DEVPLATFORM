import { expect, goTo, register, WEB } from './harness.mjs';

export default async function settings({ newUser, step, shot }) {
  const first = await newUser('settings');
  const page = first.page;
  const account = await register(page, 'Ada Lovelace');

  await step('rename and theme are saved', page, async () => {
    await goTo(page, 'Settings');
    await page.getByLabel('Name').fill('Ada King');
    await page.getByRole('button', { name: 'Save name' }).click();
    await page.getByText('Name saved.').waitFor();
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByRole('region', { name: 'Profile' }).getByLabel('Name').waitFor();
    expect((await page.getByRole('region', { name: 'Profile' }).getByLabel('Name').inputValue()) === 'Ada King', 'name not saved');
    expect((await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark', 'theme not kept');
    expect((await page.title()) === 'Settings · DevPlatform', `tab title is ${await page.title()}`);
    await shot(page, 'settings', { fullPage: true });
    await page.getByRole('button', { name: 'Light', exact: true }).click();
  });

  await step('another device appears and can be signed out', page, async () => {
    const second = await newUser('second device');
    await second.page.goto(`${WEB}/login`, { waitUntil: 'networkidle' });
    await second.page.getByLabel('Email').fill(account.email);
    await second.page.getByLabel('Password').fill(account.password);
    await second.page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await second.page.waitForURL('**/dashboard');

    await page.reload({ waitUntil: 'networkidle' });
    const devices = page.getByRole('region', { name: 'Signed-in devices' });
    await devices.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.getByText('That device has been signed out.').waitFor();
    await second.page.reload({ waitUntil: 'networkidle' });
    await second.page.waitForURL('**/login**');
    await second.context.close();
  });

  await step('password can be changed', page, async () => {
    const form = page.getByRole('region', { name: 'Password' });
    await form.getByLabel('Current password').fill('not the password');
    await form.getByLabel('New password').fill('a-brand-new-passphrase');
    await form.getByRole('button', { name: 'Change password' }).click();
    await form.getByText('Your current password is not correct').waitFor();
    await form.getByLabel('Current password').fill(account.password);
    await form.getByRole('button', { name: 'Change password' }).click();
    await page.getByText('Password changed.').waitFor();
    account.password = 'a-brand-new-passphrase';
  });

  await step('the account can be deleted', page, async () => {
    await page.getByRole('button', { name: 'Delete account…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete your account' });
    await dialog.getByLabel('Your password').fill(account.password);
    await dialog.getByRole('button', { name: 'Delete account', exact: true }).click();
    await page.waitForURL(`${WEB}/`);
    await page.goto(`${WEB}/dashboard`);
    await page.waitForURL('**/login**');
  });

  await first.context.close();
}
