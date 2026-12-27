import { expect, startDemo, WEB } from './harness.mjs';

const SCREENS = ['', '/projects', '/repositories', '/ask', '/analyses', '/review', '/planner', '/kanban', '/repos', '/explain', '/jobs', '/analytics', '/settings', '/search?q=board'];

export default async function navigation({ newUser, step, shot }) {
  const user = await newUser('navigation');
  const page = user.page;
  await startDemo(page);

  await step('keyboard shortcuts and the command palette', page, async () => {
    await page.keyboard.press('g');
    await page.keyboard.press('s');
    await page.waitForURL('**/dashboard/settings');
    await page.keyboard.press('?');
    await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).waitFor();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+k');
    await page.getByRole('option', { name: /Board: Launch sprint/ }).waitFor();
    await page.keyboard.type('launch');
    await page.keyboard.press('Enter');
    await page.waitForURL('**/dashboard/kanban?board=**');
  });

  await step('typing in a field never triggers a shortcut', page, async () => {
    await page.goto(`${WEB}/dashboard/explain`, { waitUntil: 'networkidle' });
    await page.getByLabel('Code', { exact: true }).fill('');
    await page.getByLabel('Code', { exact: true }).press('g');
    await page.getByLabel('Code', { exact: true }).press('s');
    expect(page.url().endsWith('/explain'), 'navigated while typing');
  });

  await step('no screen scrolls sideways on a phone', page, async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    const wide = [];
    for (const screen of SCREENS) {
      await page.goto(`${WEB}/dashboard${screen}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(700);
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (extra > 1) wide.push(`${screen || '/overview'} +${extra}px`);
    }
    await shot(page, 'phone-settings');
    await page.setViewportSize({ width: 1440, height: 900 });
    expect(wide.length === 0, wide.join(', '));
  });

  await user.context.close();
}
