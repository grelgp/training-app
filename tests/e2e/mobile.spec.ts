// Mobile check at 360 px (the narrowest common Android width), light and dark: every screen and
// sheet must fit the width, with every button's text inside the button, and every visible tap
// target must be at least 44 × 44 px.
// Screenshots go to test-results/screens/.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { IMPORTED_ID, importedPath, importedRun } from '../support/fixtures';
import { TODAY, connect, finger, middle, setup } from './helpers';

interface Report {
  overflow: string[];
  small: string[];
}

function audit(): Report {
  const W = document.documentElement.clientWidth;
  const desc = (el: Element): string => {
    const h = el as HTMLElement;
    const id = h.id ? '#' + h.id : '';
    const cls = h.classList.length ? '.' + [...h.classList].join('.') : '';
    const a = h.dataset.a ? `[data-a=${h.dataset.a}]` : '';
    const text = (h.textContent ?? '').trim().slice(0, 24);
    return `${el.tagName.toLowerCase()}${id}${cls}${a} "${text}"`;
  };
  const shown = (el: Element): DOMRect | null => {
    if (el.closest('[hidden], datalist, option, script, style')) return null;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') return null;
    return r;
  };
  const overflow: string[] = [];
  for (const el of document.querySelectorAll('body *')) {
    // Wide tables scroll inside their card on purpose.
    if (el.parentElement?.closest('.scroll')) continue;
    const r = shown(el);
    if (r && (r.left < -0.5 || r.right > W + 0.5)) overflow.push(`${desc(el)} spans ${Math.round(r.left)}–${Math.round(r.right)} of ${W}`);
  }
  if (document.documentElement.scrollWidth > W) overflow.push(`page scrolls sideways: ${document.documentElement.scrollWidth} > ${W}`);
  // A label wider than its own button spills onto its neighbours (the sync pill cuts its text on purpose).
  for (const el of document.querySelectorAll('button')) {
    if (!shown(el) || getComputedStyle(el).overflow === 'hidden') continue;
    if (el.scrollWidth > el.clientWidth + 1) overflow.push(`${desc(el)}: its text is ${el.scrollWidth} px wide, the button ${el.clientWidth} px`);
  }
  const small: string[] = [];
  for (const el of document.querySelectorAll('button, input, textarea, select, a[href], [data-a]')) {
    const r = shown(el);
    if (r && (r.width < 43.5 || r.height < 43.5)) small.push(`${desc(el)} is ${r.width.toFixed(1)} × ${r.height.toFixed(1)}`);
  }
  return { overflow, small };
}

async function check(page: Page, name: string, scheme: string, opts: { fullPage?: boolean } = {}): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  const r = await page.evaluate(audit);
  const path = `test-results/screens/${name}-${scheme}.png`;
  if (opts.fullPage === false) await page.screenshot({ path });
  else {
    // A viewport as tall as the page, so the fixed nav and bars sit where they belong.
    const vp = page.viewportSize() ?? { width: 360, height: 780 };
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width: vp.width, height: Math.max(vp.height, h) });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path });
    await page.setViewportSize(vp);
  }
  expect.soft(r.overflow, `${name} (${scheme}): nothing wider than the screen`).toEqual([]);
  expect.soft(r.small, `${name} (${scheme}): tap targets of at least 44 × 44`).toEqual([]);
}

const sheet = { fullPage: false };

for (const scheme of ['light', 'dark'] as const) {
  test(`every screen and sheet fits a 360 px phone (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const { gh } = await setup(page, { importer: true });
    const back = () => page.evaluate(() => history.back());
    await check(page, '01-today-not-connected', scheme);

    await page.locator('#nav button[data-v="set"]').click();
    await check(page, '02-settings-empty', scheme);
    await page.locator('#nav button[data-v="today"]').click();
    const coach = JSON.parse(gh.text('coach.json') ?? '{}');
    coach.templates['Gym D'] = {
      kind: 'gym',
      sub: 'Supersets',
      ex: [
        ['Calf raise on the leg press', 3, '12–15', 'superset with leg raises'],
        ['Hanging leg raise', 3, '10', '75"'],
        ['Leg extension', 1, '10–12', 'superset with the hang'],
        ['Dead hang', 2, '20–30', '60"', 'sec'],
      ],
    };
    coach.next['Gym D|Calf raise on the leg press'] = { kg: 102.5, reps: 15, note: 'Slow on the way down, 2 s at the bottom.' };
    gh.write('coach.json', JSON.stringify(coach, null, 2) + '\n');
    await connect(page, gh);
    await expect(page.locator('.card.plan button[data-a="import"]')).toBeVisible();
    await check(page, '03-today', scheme);

    await page.locator('#nav button[data-v="log"]').click();
    await check(page, '04-history', scheme);
    await page.locator('#nav button[data-v="stats"]').click();
    await check(page, '05-progress', scheme);
    await page.locator('#nav button[data-v="set"]').click();
    await page.locator('button[data-a="stest"]').click();
    await expect(page.locator('#s-msg')).toContainText('Connecté à tester/training-data');
    await check(page, '06-settings', scheme);
    await page.locator('#nav button[data-v="today"]').click();

    await page.locator('button[data-a="pick"][data-t="Boxing"]').click();
    await check(page, '07-sheet-boxing', scheme, sheet);
    await back();
    await page.locator('button[data-a="pick"][data-t="Other sport"]').click();
    await page.locator('button[data-a="qrpe"][data-v="7"]').click();
    await check(page, '08-sheet-other-sport', scheme, sheet);
    await back();

    await page.locator('button[data-a="pick"][data-t="Gym A"]').click();
    await page.locator('#kg-0-0').fill('55');
    await page.locator('button[data-a="tick"][data-i="0"][data-j="0"]').click();
    await page.locator('button[data-a="tick"][data-i="0"][data-j="1"]').click();
    await expect(page.locator('#rest')).toBeVisible();
    await check(page, '09-gym-editor', scheme);
    // The clock is fixed here: − until the rest is over.
    for (let k = 0; k < 8; k++) await page.locator('button[data-a="radj"][data-v="-15"]').click();
    await expect(page.locator('#rest')).toHaveClass(/over/);
    await check(page, '09b-rest-over', scheme, sheet);
    // The exercise picker: a group, a name picked, then a search with a new name.
    await page.locator('button[data-a="pkopen"]').click();
    await page.locator('#pk-l button[data-a="pksel"]').first().click();
    await check(page, '09c-picker', scheme, sheet);
    await page.locator('#pk-q').fill('Développé incliné haltères');
    await check(page, '09d-picker-search', scheme, sheet);
    await back();
    await expect(page.locator('#sheet')).toBeHidden();
    await page.locator('button[data-a="finish"]').click();
    await check(page, '10-sheet-finish', scheme, sheet);
    await page.locator('button[data-a="save"]').click();
    await expect(page.locator('#toast')).toContainText('Enregistré : Gym A');

    // Supersets, one with a hold and fewer sets of its first exercise; efforts open and closed.
    await page.locator('button[data-a="pick"][data-t="Gym D"]').click();
    await page.locator('button[data-a="round"][data-i="0"][data-j="0"]').click();
    await page.locator('button[data-a="rate"][data-i="0"]').click();
    await page.locator('button[data-a="xrpe"][data-i="0"][data-v="8.5"]').click();
    await page.locator('#xn-0').fill('Left calf tight on the last reps, easier with a slower tempo');
    await page.locator('button[data-a="rate"][data-i="0"]').click();
    await page.locator('button[data-a="rate"][data-i="1"]').click();
    await expect(page.locator('#rest')).toBeVisible();
    await check(page, '10a-superset', scheme);
    // The first title held, then dragged: every card is folded.
    const f = await finger(page),
      p = await middle(page.locator('#ex0 .ss-h b'));
    await f.down(p.x, p.y);
    await expect(page.locator('body.sorting')).toHaveCount(1);
    await f.move(p.x, p.y + 40);
    await check(page, '10a1-reorder', scheme, sheet);
    await f.move(p.x, p.y);
    await f.up();
    await page.locator('button[data-a="sssplit"][data-i="0"]').click();
    await check(page, '10a2-superset-split', scheme);
    await page.locator('button[data-a="leave"]').click();
    await page.locator('button[data-a="drop"]').click();
    await page.locator('button[data-a="drop"]').click();

    await page.locator('button[data-a="pick"][data-t="Cal push"]').click();
    await check(page, '10b-cal-editor', scheme);
    await page.locator('button[data-a="hold"][data-i="0"][data-j="0"]').click();
    await check(page, '10c-hold-ready', scheme, sheet);
    await page.locator('button[data-a="hgo"]').click();
    await expect(page.locator('#hold')).toHaveClass(/ph-hold/);
    await check(page, '10d-hold', scheme, sheet);
    await page.locator('button[data-a="hcancel"]').click();
    await page.locator('button[data-a="tick"][data-i="0"][data-j="0"]').click();
    await page.locator('button[data-a="leave"]').click();
    await expect(page.locator('#rrest')).toHaveText('Repos 1:00 · Wall handstand hold');
    await check(page, '11-today-resume', scheme);
    await page.locator('button[data-a="pick"][data-t="Run"]').click();
    await check(page, '12-sheet-unfinished', scheme, sheet);
    await page.locator('button[data-a="cnew"]').click();
    await page.locator('button[data-a="cnew"]').click();
    await expect(page.locator('.ed-h b')).toHaveText('Course');
    await page.locator('#r-mm').fill('36');
    await page.locator('#r-ss').fill('40');
    await check(page, '13-run', scheme);
    await page.locator('button[data-a="rtype"][data-v="Intervals"]').click();
    await page.locator('#r-mm').fill('3');
    await page.locator('#r-ss').fill('58');
    await check(page, '14-run-intervals', scheme);
    await page.locator('button[data-a="saverun"]').click();
    await expect(page.locator('#toast')).toContainText('Course enregistrée');
    await check(page, '15-today-done', scheme);

    // Import from Garmin: a run comes in from the watch, and its card asks for the effort.
    gh.runSteps = 1;
    gh.onRunComplete = () => gh.write(importedPath(TODAY), importedRun(TODAY));
    await page.locator('button[data-a="pick"][data-t="Run"]').click();
    await page.locator('button[data-a="import"]').click();
    await expect(page.locator('#imp .smsg')).toHaveText('Import depuis Garmin… environ une minute.');
    await check(page, '16-run-importing', scheme);
    await expect(page.locator('#toast')).toContainText('Course importée : Fractionné', { timeout: 10_000 });
    await check(page, '17-today-imported', scheme);
    await page.locator(`.card.plan button[data-id="${IMPORTED_ID}"]`).click();
    await page.locator('.laps summary').click();
    await check(page, '17b-run-watch', scheme);
    await page.locator('button[data-a="leave"]').click();
    await page.locator('.resume button[data-a="drop"]').click();
    await page.locator('.resume button[data-a="drop"]').click();

    // A revoked token: the pill and a note say what to do.
    gh.token = 'a-new-token-not-on-the-phone';
    await page.locator('.pill').first().click();
    await expect(page.locator('.pill').first()).toHaveText('Token refusé');
    await check(page, '18-today-token-rejected', scheme);
  });
}

// The purple theme (a setup link, as on a second person's phone): the main screens, for the
// screenshots and the same checks.
for (const scheme of ['light', 'dark'] as const) {
  test(`the purple theme fits a 360 px phone (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    const { gh } = await setup(page, { path: './?theme=purple' });
    await expect(page.locator('html')).toHaveAttribute('data-accent', 'purple');
    await connect(page, gh);
    await check(page, 'p1-today', scheme);
    await page.locator('#nav button[data-v="stats"]').click();
    await check(page, 'p2-progress', scheme);
    await page.locator('#nav button[data-v="set"]').click();
    await check(page, 'p3-settings', scheme);
    await page.locator('#nav button[data-v="today"]').click();
    await page.locator('button[data-a="pick"][data-t="Gym A"]').click();
    await page.locator('#kg-0-0').fill('20');
    await page.locator('button[data-a="tick"][data-i="0"][data-j="0"]').click();
    await expect(page.locator('#rest')).toBeVisible();
    await check(page, 'p4-gym-editor', scheme);
    await page.locator('button[data-a="pkopen"]').click();
    await page.locator('#pk-l button[data-a="pksel"]').first().click();
    await check(page, 'p4b-picker', scheme, sheet);
    await page.locator('button[data-a="pkclose"]').click();
    await page.locator('button[data-a="leave"]').click();
    await page.locator('button[data-a="pick"][data-t="Cal push"]').click();
    await page.locator('button[data-a="cnew"]').click();
    await page.locator('button[data-a="cnew"]').click();
    await page.locator('button[data-a="hold"][data-i="0"][data-j="0"]').click();
    await page.locator('button[data-a="hgo"]').click();
    await expect(page.locator('#hold')).toHaveClass(/ph-hold/);
    await check(page, 'p5-hold', scheme, sheet);
  });
}
