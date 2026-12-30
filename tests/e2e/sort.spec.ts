// Reordering the exercises of a workout: hold a title, every card folds, drag, let go.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { connect, finger, middle, oneNewFile, setup } from './helpers';

const titles = (page: Page) => page.locator('#exs h3');
const title = (page: Page, name: string) => titles(page).filter({ hasText: name });
const sorting = (page: Page) => page.locator('body.sorting');
const scroll = (page: Page) => page.evaluate(() => Math.round(scrollY));

/** Gym D: seven cards, one of them a superset, so the workout is several screens long. */
async function openLong(page: Page) {
  const { gh, consoleLines } = await setup(page);
  const coach = JSON.parse(gh.text('coach.json') ?? '{}');
  coach.templates['Gym D'] = {
    kind: 'gym',
    sub: 'Long',
    ex: [
      ['Squat', 3, '6', "2'"],
      ['Leg curl', 3, '12', '60"'],
      ['Calf raise', 3, '15', 'superset with leg raises'],
      ['Leg raise', 3, '10', '75"'],
      ['Lunge', 3, '10', '90"'],
      ['Hip thrust', 3, '10', '90"'],
      ['Row', 3, '10', '90"'],
      ['Face pull', 3, '15', '60"'],
    ],
  };
  gh.write('coach.json', JSON.stringify(coach, null, 2) + '\n');
  await connect(page, gh);
  await page.locator('button[data-a="pick"][data-t="Gym D"]').click();
  return { gh, consoleLines };
}

test('holding a title folds every exercise, and dragging moves it', async ({ page }) => {
  const { gh, consoleLines } = await setup(page, { connect: true });
  const f = await finger(page);
  await page.locator('button[data-a="start"][data-t="Gym B"]').click();
  await page.locator('#kg-0-0').fill('60');
  await page.locator('button[data-a="tick"][data-i="0"][data-j="0"]').click();
  await expect(page.locator('#rest small')).toHaveText('Repos · Back squat');
  // An exercise added during the workout goes last…
  await page.locator('button[data-a="pkopen"]').click();
  await page.locator('#pk-q').fill('Bench press');
  await page.locator('#pk-l button[data-a="pksel"]').first().click();
  await page.locator('button[data-a="pkadd"]').click();
  await expect(titles(page)).toHaveText(['Back squat', 'Leg curl', 'Farmer\'s carry', 'Bench press']);

  // …then up to second place. The folded card stays under the finger.
  const from = await middle(title(page, 'Bench press'));
  await f.down(from.x, from.y);
  await expect(sorting(page)).toHaveCount(1);
  await expect(page.locator('#exs input:visible')).toHaveCount(0);
  await expect(page.locator('#exs .x:visible')).toHaveCount(0);
  const card = await middle(page.locator('.ex.lift'));
  expect(Math.abs(card.y - from.y)).toBeLessThan(2);
  await expect(page.locator('.ex.lift h3')).toHaveText('Bench press');
  const to = await middle(title(page, 'Leg curl'));
  await f.move(from.x, to.y - 4);
  await f.up();
  await expect(sorting(page)).toHaveCount(0);
  await expect(titles(page)).toHaveText(['Back squat', 'Bench press', 'Leg curl', 'Farmer\'s carry']);
  // It unfolds where it was dropped, and what was typed is still there.
  expect(Math.abs((await middle(title(page, 'Bench press'))).y - to.y)).toBeLessThan(30);
  await expect(page.locator('#kg-0-0')).toHaveValue('60');
  await expect(page.locator('#rest small')).toHaveText('Repos · Back squat');

  // The first one down to the end: its rest follows it.
  await page.evaluate(() => scrollTo(0, 0));
  const a = await middle(title(page, 'Back squat'));
  await f.down(a.x, a.y);
  await expect(sorting(page)).toHaveCount(1);
  await f.move(a.x, (await middle(title(page, 'Farmer\'s carry'))).y + 40);
  await f.up();
  await expect(titles(page)).toHaveText(['Bench press', 'Leg curl', 'Farmer\'s carry', 'Back squat']);
  await expect(page.locator('#kg-3-0')).toHaveValue('60');
  await page.locator('#rest button[data-a="radj"][data-v="15"]').click();
  await expect(page.locator('#ex3 .ex-h small').first()).toContainText('repos 2:15');

  // The order is kept when the app closes, and in the file.
  await page.reload();
  await page.locator('button[data-a="resume"]').click();
  await expect(titles(page)).toHaveText(['Bench press', 'Leg curl', 'Farmer\'s carry', 'Back squat']);
  await page.locator('button[data-a="tick"][data-i="1"][data-j="0"]').click();
  const before = gh.sessionPaths();
  await page.locator('button[data-a="finish"]').click();
  await page.locator('button[data-a="save"]').click();
  const path = await oneNewFile(gh, before);
  expect(JSON.parse(gh.text(path) ?? '{}').ex.map((e: { name: string }) => e.name)).toEqual(['Leg curl', 'Back squat']);
  expect(consoleLines.filter((l) => l.startsWith('pageerror'))).toEqual([]);
});

test('a swipe scrolls, and a title let go in place changes nothing', async ({ page }) => {
  await openLong(page);
  const f = await finger(page);
  const order = await titles(page).allTextContents();
  // A swipe that starts on a title scrolls the page.
  const a = await middle(title(page, 'Leg curl'));
  await f.down(a.x, a.y);
  await f.move(a.x, a.y - 250);
  await page.waitForTimeout(500);
  await expect(sorting(page)).toHaveCount(0);
  await f.up();
  await expect.poll(() => scroll(page)).toBeGreaterThan(150);

  // Held, then let go without moving: back as it was.
  await title(page, 'Lunge').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const y = await scroll(page),
    b = await middle(title(page, 'Lunge'));
  await f.down(b.x, b.y);
  await expect(sorting(page)).toHaveCount(1);
  await f.up();
  await expect(sorting(page)).toHaveCount(0);
  expect(await scroll(page)).toBe(y);
  await expect(titles(page)).toHaveText(order);

  // Holding × folds nothing.
  const x = await middle(page.locator('button[data-a="rmex"][data-i="4"]'));
  await f.down(x.x, x.y);
  await page.waitForTimeout(500);
  await expect(sorting(page)).toHaveCount(0);
  await f.up();
});

test('a superset moves whole, and the page scrolls when dragging near an edge', async ({ page }) => {
  await openLong(page);
  const f = await finger(page);
  // From the top of the screen, far down the page: the list above is out of sight.
  await title(page, 'Face pull').evaluate((el) => scrollBy(0, el.getBoundingClientRect().top - 90));
  const a = await middle(title(page, 'Face pull'));
  await f.down(a.x, a.y);
  await expect(sorting(page)).toHaveCount(1);
  const held = await scroll(page);
  // Held near the edge, nothing scrolls until the finger goes that way.
  await page.waitForTimeout(300);
  expect(await scroll(page)).toBe(held);
  await f.move(a.x, 66);
  await expect.poll(() => middle(title(page, 'Squat')).then((p) => p.y)).toBeGreaterThan(60);
  await f.up();
  await expect(titles(page)).toHaveText(['Face pull', 'Squat', 'Leg curl', 'A Calf raise', 'B Leg raise', 'Lunge', 'Hip thrust', 'Row']);
  await expect(title(page, 'Face pull')).toBeInViewport();

  // The superset, held by its header, goes past the next exercise.
  await page.locator('.ss-h').evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const s = await middle(page.locator('.ss-h b'));
  await f.down(s.x, s.y);
  await expect(sorting(page)).toHaveCount(1);
  await expect(page.locator('.ex.lift h3')).toHaveText(['A Calf raise', 'B Leg raise']);
  await f.move(s.x, (await middle(title(page, 'Lunge'))).y);
  await f.up();
  await expect(titles(page)).toHaveText(['Face pull', 'Squat', 'Leg curl', 'Lunge', 'A Calf raise', 'B Leg raise', 'Hip thrust', 'Row']);
  await expect(page.locator('.ss')).toHaveCount(1);
  // Its round still ticks both.
  await page.locator('button[data-a="round"][data-i="4"][data-j="0"]').click();
  await expect(page.locator('#setc')).toHaveText('2 séries faites sur 24');
});

test('leaving the workout during a drag drops nothing', async ({ page }) => {
  await openLong(page);
  const f = await finger(page);
  const order = await titles(page).allTextContents();
  const a = await middle(title(page, 'Leg curl'));
  await f.down(a.x, a.y);
  await expect(sorting(page)).toHaveCount(1);
  await f.move(a.x, a.y + 120);
  await page.evaluate(() => history.back());
  await expect(page.locator('.resume b')).toHaveText('Gym D en cours');
  await expect(sorting(page)).toHaveCount(0);
  await f.up();
  await page.locator('button[data-a="resume"]').click();
  await expect(titles(page)).toHaveText(order);
});
