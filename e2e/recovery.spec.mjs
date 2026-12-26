/**
 * Email confirmation and password reset. The API must run in development with no mail
 * provider, so that it prints each email; point API_LOG at the file it logs to.
 */
import { readFileSync } from 'node:fs';
import { expect, register, WEB } from './harness.mjs';

/** The newest link of one kind that was printed for this address. */
const linkFor = async (email, path) => {
  for (let i = 0; i < 100; i++) {
    const message = readFileSync(process.env.API_LOG, 'utf8').split('Email NOT sent').reverse()
      .find((part) => part.includes(`To: ${email}`) && part.includes(`/${path}#token=`));
    const found = message?.match(new RegExp(`https?://\\S+/${path}#token=[\\w-]+`));
    if (found) return found[0];
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`no ${path} link was printed for ${email}`);
};

export default async function recovery({ newUser, step, shot }) {
  if (!process.env.API_LOG) {
    console.log('SKIP recovery: set API_LOG to the API output file');
    return;
  }

  const owner = await newUser('recovery');
  const page = owner.page;
  const { email, password } = await register(page, 'Margaret Hamilton');
  const NEW_PASSWORD = 'a-different-battery-staple';
  let resetLink;

  await step('the address is confirmed from the emailed link', page, async () => {
    await page.goto(`${WEB}/dashboard/settings`, { waitUntil: 'networkidle' });
    await page.getByText('Your email address is not confirmed.').waitFor();
    await shot(page, 'email-unconfirmed');
    await page.goto(await linkFor(email, 'verify-email'));
    await page.getByRole('button', { name: 'Confirm my address' }).click();
    await page.getByText('Your address is confirmed.').waitFor();
    await page.getByRole('link', { name: 'Continue to your workspace' }).click();
    await page.waitForURL('**/dashboard');
    await page.goto(`${WEB}/dashboard/settings`, { waitUntil: 'networkidle' });
    await page.getByText('email confirmed', { exact: true }).waitFor();
  });

  const visitor = await newUser('forgetful', { width: 390, height: 844 });
  const other = visitor.page;

  await step('a forgotten password is replaced on a phone', other, async () => {
    await other.goto(`${WEB}/login`, { waitUntil: 'networkidle' });
    await other.getByRole('link', { name: 'Forgot your password?' }).click();
    await other.getByLabel('Email').fill(email);
    await other.getByRole('button', { name: 'Send the link' }).click();
    await other.getByText('If an account uses that address').waitFor();
    const extra = await other.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(extra <= 1, `scrolls sideways by ${extra}px`);
    await shot(other, 'forgot-password');

    resetLink = await linkFor(email, 'reset-password');
    await other.goto(resetLink);
    await other.getByLabel('New password').fill(NEW_PASSWORD);
    await shot(other, 'reset-password');
    await other.getByRole('button', { name: 'Save password' }).click();
    await other.getByText('Your password was changed.').waitFor();
  });

  await step('the old session and the old password stop working', page, async () => {
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForURL('**/login**');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByText('Incorrect email or password').waitFor();
    await page.getByLabel('Password').fill(NEW_PASSWORD);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL('**/dashboard**');
  });

  await step('a used link is refused', other, async () => {
    await other.goto(resetLink);
    await other.getByLabel('New password').fill('yet-another-password');
    await other.getByRole('button', { name: 'Save password' }).click();
    await other.getByText('already been used').waitFor();
  });

  await owner.context.close();
  await visitor.context.close();
}
