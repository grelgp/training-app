// The app's colour: purple from a setup link (before the token, and kept on the phone) or from
// coach.json's "theme", which wins. The repo name comes from the link too.

import { expect, test } from '@playwright/test';
import { coachText } from '../support/fixtures';
import { connect, setup } from './helpers';

const PURPLE = 'rgb(124, 58, 237)';
const RED = 'rgb(201, 58, 28)';
const bandColour = (page: import('@playwright/test').Page) =>
  page.locator('.band').first().evaluate((el) => getComputedStyle(el).backgroundColor);

test('a setup link colours the app purple and fills in the repo name', async ({ page }) => {
  const repos = new Set<string>();
  page.on('request', (r) => {
    const m = /api\.github\.com\/repos\/[^/]+\/([^/?]+)/.exec(r.url());
    if (m) repos.add(m[1] as string);
  });
  const { gh } = await setup(page, { path: './?theme=purple&repo=training-data-sam' });
  gh.repo = 'training-data-sam';
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-accent', 'purple');
  expect(await bandColour(page)).toBe(PURPLE);
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content', '#7c3aed');
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/training-app/apple-touch-icon-purple.png');
  const icon = await page.request.get('apple-touch-icon-purple.png');
  expect(icon.ok()).toBe(true);

  await page.locator('#nav button[data-v="set"]').click();
  await expect(page.locator('#s-repo')).toHaveValue('training-data-sam');

  // Kept on this phone: opened without the link, the app stays purple with the same repo.
  await page.goto('./');
  await expect(html).toHaveAttribute('data-accent', 'purple');
  await page.locator('#nav button[data-v="set"]').click();
  await expect(page.locator('#s-repo')).toHaveValue('training-data-sam');
  await page.locator('#s-owner').fill(gh.owner);
  await page.locator('#s-token').fill(gh.token);
  await page.locator('button[data-a="ssave"]').click();
  await expect(page.locator('#s-msg')).toHaveText('Enregistré et synchronisé.');
  expect([...repos]).toEqual(['training-data-sam']);
  // The fixture's coach.json sets no colour, so the link's stays.
  await expect(html).toHaveAttribute('data-accent', 'purple');
});

test("coach.json's theme colours the app, and wins over the setup link", async ({ page }) => {
  const { gh } = await setup(page);
  const html = page.locator('html');
  await expect(html).not.toHaveAttribute('data-accent');
  expect(await bandColour(page)).toBe(RED);
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', '/training-app/apple-touch-icon.png');

  gh.write('coach.json', coachText().replace('"v": 1,', '"v": 1,\n  "theme": "purple",'));
  await connect(page, gh);
  await expect(html).toHaveAttribute('data-accent', 'purple');
  expect(await bandColour(page)).toBe(PURPLE);
  await expect(page.locator('meta[name="theme-color"]').nth(1)).toHaveAttribute('content', '#5b21b6');

  // Back to red in coach.json, even with a purple setup link.
  gh.write('coach.json', coachText().replace('"v": 1,', '"v": 1,\n  "theme": "red",'));
  await page.goto('./?theme=purple');
  await expect(page.locator('.pill').first()).toHaveText('Synchro à l’instant');
  await expect(html).not.toHaveAttribute('data-accent');
  expect(await bandColour(page)).toBe(RED);
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute('content', '#c93a1c');
});
