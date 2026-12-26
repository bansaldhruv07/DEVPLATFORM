/** Saved conversations survive a reload and can be continued and deleted. Uses GitHub and Gemini. */
import { expect, goTo, register } from './harness.mjs';

export default async function conversations({ newUser, step, shot }) {
  const user = await newUser('conversations');
  const page = user.page;
  await register(page, 'Margaret Hamilton');
  const talk = page.getByRole('region', { name: 'Conversation' });
  const box = page.getByLabel('Your question');
  const answered = () => talk.getByRole('button', { name: /sources/ });
  const first = 'What does pLimit return?';

  await step('index a repository and ask two questions', page, async () => {
    await goTo(page, 'Ask codebase');
    await page.getByRole('button', { name: 'sindresorhus/p-limit' }).click();
    await page.getByText(/\d+ files · \d+ chunks/).waitFor({ timeout: 150_000 });
    await box.fill(first);
    await box.press('Enter');
    await answered().first().waitFor({ timeout: 90_000 });
    await box.fill('And what happens to the queue?');
    await box.press('Enter');
    await answered().nth(1).waitFor({ timeout: 90_000 });
  });

  await step('the conversation is still there after a reload', page, async () => {
    await page.reload({ waitUntil: 'networkidle' });
    await talk.getByRole('button', { name: 'History' }).click();
    const panel = page.getByRole('dialog', { name: 'Saved conversations' });
    await panel.getByRole('button', { name: new RegExp(first.replace('?', '\\?')) }).first().click();
    await talk.getByText('And what happens to the queue?').waitFor();
    expect((await answered().count()) === 2, `${await answered().count()} answers restored`);
    await answered().first().click();
    await page.getByRole('complementary', { name: 'Evidence' }).getByRole('button', { name: /Sources/ }).waitFor();
    await shot(page, 'conversation-restored');
  });

  await step('start a new one, then delete the old one', page, async () => {
    await talk.getByRole('button', { name: 'New conversation' }).click();
    await talk.getByText('Ask about p-limit').waitFor();
    await talk.getByRole('button', { name: 'History' }).click();
    const panel = page.getByRole('dialog', { name: 'Saved conversations' });
    await panel.getByRole('button', { name: /^Delete conversation/ }).click();
    await panel.getByRole('button', { name: 'Delete?' }).click();
    await panel.getByText('Nothing saved for this repository yet.').waitFor();
    await page.keyboard.press('Escape');
  });

  await user.context.close();
}
