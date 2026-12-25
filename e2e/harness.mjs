/**
 * A small browser test harness. Start both apps, then:
 *   WEB=http://localhost:3000 npm run e2e
 * It uses an installed Edge (Windows) or Chrome, so no browser download is needed.
 */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

export const WEB = process.env.WEB ?? 'http://localhost:3000';
const CHANNEL = process.env.BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : 'chrome');
const SHOTS = new URL('./shots/', import.meta.url);

const problems = [];
const results = [];

const watch = (page, who) => {
  page.setDefaultTimeout(25_000);
  page.on('pageerror', (e) => problems.push(`[${who}] ${e.message.slice(0, 200)}`));
  page.on('console', (m) => {
    if (m.type() !== 'error' && m.type() !== 'warning') return;
    // Failed requests that a test provokes on purpose show up here; status is checked separately.
    if (m.text().startsWith('Failed to load resource')) return;
    problems.push(`[${who}] console ${m.text().slice(0, 200)}`);
  });
  page.on('response', (r) => {
    if (r.status() >= 500) problems.push(`[${who}] HTTP ${r.status()} ${r.url()}`);
  });
  return page;
};

export const createSuite = async () => {
  mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ channel: CHANNEL, headless: true });

  const newUser = async (who, viewport = { width: 1440, height: 900 }) => {
    const context = await browser.newContext({
      viewport,
      permissions: ['clipboard-read', 'clipboard-write'],
    });
    return { context, page: watch(await context.newPage(), who) };
  };

  const step = async (name, page, run) => {
    const started = Date.now();
    try {
      const note = await run();
      results.push({ ok: true });
      console.log(`PASS ${name} (${((Date.now() - started) / 1000).toFixed(1)}s) ${note ?? ''}`);
    } catch (error) {
      results.push({ ok: false });
      await page
        .screenshot({ path: new URL(`fail-${name.replace(/\W+/g, '-')}.png`, SHOTS).pathname.slice(process.platform === 'win32' ? 1 : 0) })
        .catch(() => {});
      console.log(`FAIL ${name}: ${error.message.split('\n').slice(0, 3).join(' | ')}`);
    }
  };

  const shot = (page, name, options = {}) =>
    page.screenshot({
      path: new URL(`${name}.png`, SHOTS).pathname.slice(process.platform === 'win32' ? 1 : 0),
      ...options,
    });

  const finish = async () => {
    const failed = results.filter((r) => !r.ok).length;
    console.log(`\n${results.length - failed} passed, ${failed} failed`);
    console.log(`browser problems: ${problems.length ? `\n  ${[...new Set(problems)].join('\n  ')}` : 'none'}`);
    await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 4000))]);
    process.exit(failed || problems.length ? 1 : 0);
  };

  return { newUser, step, shot, finish };
};

export const expect = (condition, message) => {
  if (!condition) throw new Error(message);
};

export const goTo = async (page, label) => {
  await page.getByRole('navigation', { name: 'Workspace' }).first().getByRole('link', { name: label }).click();
  await page.waitForTimeout(500);
};

export const startDemo = async (page) => {
  await page.goto(WEB, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Try the live demo' }).first().click();
  await page.waitForURL('**/dashboard');
  await page.getByRole('heading', { name: /Hello/ }).waitFor();
};

export const register = async (page, name) => {
  const email = `${name.toLowerCase().replace(/\W+/g, '')}-${Date.now()}@example.com`;
  const password = 'correct-horse-battery';
  await page.goto(`${WEB}/register`, { waitUntil: 'networkidle' });
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.waitForURL('**/dashboard');
  return { email, password };
};
