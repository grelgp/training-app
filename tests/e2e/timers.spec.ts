// Rest and hold timers at 390×844 on a paused fake clock that the tests move: the rest countdown
// after a ticked set (−, +, Skip, the end, on Today), the hold timer for timed sets (countdown,
// stopped by hand, per side, max) and the times it writes. Vibrations, beeps and the screen wake
// lock are recorded instead of reaching the device.

import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { NOW, connect, oneNewFile, setup } from './helpers';

interface Probe {
  vib: number[][];
  beeps: number;
  /** Screen wake locks held. */
  lock: number;
}

async function probe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const p: Probe = { vib: [], beeps: 0, lock: 0 };
    (window as unknown as { __probe: Probe }).__probe = p;
    navigator.vibrate = ((v: number | Iterable<number>) => {
      p.vib.push(typeof v === 'number' ? [v] : [...v]);
      return true;
    }) as Navigator['vibrate'];
    const osc = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function (this: AudioContext) {
      p.beeps++;
      return osc.call(this);
    };
    Object.defineProperty(navigator, 'wakeLock', {
      value: {
        request: async () => {
          p.lock++;
          let on = true;
          return Object.assign(new EventTarget(), {
            release: async () => {
              if (on) p.lock--;
              on = false;
            },
          });
        },
      },
    });
  });
}

const probed = (page: Page): Promise<Probe> => page.evaluate(() => (window as unknown as { __probe: Probe }).__probe);

test('a ticked set starts the rest timer: −, +, Skip, the end, and Today', async ({ page }) => {
  await probe(page);
  await setup(page, { connect: true, clock: 'fake' });
  await page.clock.pauseAt(NOW.getTime() + 60_000);
  const rest = page.locator('#rest'),
    time = rest.locator('b');

  await page.locator('button[data-a="pick"][data-t="Gym A"]').click();
  await expect(rest).toBeHidden();
  await page.locator('button[data-a="tick"][data-i="0"][data-j="0"]').click();
  await expect(rest.locator('small')).toHaveText('Repos · Bench press');
  await expect(time).toHaveText('2:00');
  await page.clock.runFor(1_000);
  await expect(time).toHaveText('1:59');
  // The header leaves the rest to the panel.
  await expect(page.locator('#clock')).toHaveText('0 min');
  expect((await probed(page)).lock).toBe(1);

  // − and + change this rest, and the exercise keeps the new length.
  await rest.locator('[data-a="radj"][data-v="15"]').click();
  await expect(time).toHaveText('2:14');
  await rest.locator('[data-a="radj"][data-v="-15"]').click();
  await rest.locator('[data-a="radj"][data-v="-15"]').click();
  await expect(time).toHaveText('1:44');
  await expect(page.locator('#ex0 .ex-h small').first()).toHaveText('3 × 5 · repos 1:45');

  await page.clock.runFor(103_000);
  await expect(time).toHaveText('0:01');
  expect((await probed(page)).vib).toEqual([]);
  await page.clock.runFor(1_000);
  await expect(rest).toHaveClass(/over/);
  await expect(rest.locator('small')).toHaveText('Repos fini · Bench press');
  await expect(time).toHaveText('+0:00');
  await expect(rest.locator('[data-a="rskip"]')).toHaveText('OK');
  await expect(rest.locator('[data-a="radj"]').first()).toBeHidden();
  const p = await probed(page);
  expect(p.vib).toEqual([[300, 120, 300]]);
  // The screen may turn off again once the rest is over.
  expect(p.lock).toBe(0);
  // 3, 2, 1 and the end.
  await expect.poll(async () => (await probed(page)).beeps).toBeGreaterThanOrEqual(6);
  await page.clock.runFor(5_000);
  await expect(time).toHaveText('+0:05');

  // The next set rests 1:45 too. Skip ends a rest.
  await page.locator('button[data-a="tick"][data-i="0"][data-j="1"]').click();
  await expect(rest).not.toHaveClass(/over/);
  await expect(time).toHaveText('1:45');
  await rest.locator('[data-a="rskip"]').click();
  await expect(rest).toBeHidden();
  expect((await probed(page)).lock).toBe(0);

  // Unticking the set that started a rest cancels it.
  await page.locator('button[data-a="tick"][data-i="0"][data-j="2"]').click();
  await expect(rest).toBeVisible();
  await page.locator('button[data-a="tick"][data-i="0"][data-j="2"]').click();
  await expect(rest).toBeHidden();

  // The rest goes on, and shows, on Today and after the app restarts.
  await page.locator('button[data-a="tick"][data-i="1"][data-j="0"]').click();
  await expect(time).toHaveText('1:30');
  await page.locator('button[data-a="leave"]').click();
  await expect(page.locator('#rrest')).toHaveText('Repos 1:30 · Seated row');
  await page.clock.runFor(30_000);
  await expect(page.locator('#rrest')).toHaveText('Repos 1:00 · Seated row');
  await page.reload();
  await expect(page.locator('#rrest')).toHaveText('Repos 1:00 · Seated row');
  await page.locator('button[data-a="resume"]').click();
  await expect(time).toHaveText('1:00');

  // Saving the workout ends it.
  await page.locator('button[data-a="finish"]').click();
  await page.locator('button[data-a="save"]').click();
  await expect(page.locator('#toast')).toContainText('Enregistré : Gym A · 3 séries');
  await expect(page.locator('#rrest')).toHaveCount(0);
  expect((await probed(page)).lock).toBe(0);
});

test('timed sets have a hold timer that fills in the time: countdown, stopped, per side, max', async ({ page }) => {
  await probe(page);
  const { gh } = await setup(page, { clock: 'fake' });
  const coach = JSON.parse(gh.text('coach.json') ?? '{}');
  coach.templates.Core = {
    kind: 'cal',
    sub: 'Holds',
    ex: [
      ['Side plank', 2, '20/side', '30"', 'sec'],
      ['L-sit', 2, 'max', '60"', 'sec'],
    ],
  };
  coach.next['Core|L-sit'] = { reps: 10 };
  gh.write('coach.json', JSON.stringify(coach, null, 2) + '\n');
  await connect(page, gh);
  await page.clock.pauseAt(NOW.getTime() + 60_000);
  const hold = page.locator('#hold'),
    digits = hold.locator('.hd');

  await page.locator('button[data-a="pick"][data-t="Cal push"]').click();
  await expect(page.locator('#ex0 h3')).toHaveText('Wall handstand hold');
  await expect(page.locator('#ex0 button[data-a="hold"]')).toHaveCount(2);
  await expect(page.locator('#ex1 button[data-a="hold"]')).toHaveCount(0);

  // Set 1 counts down from its hint, stops by itself and is ticked.
  await page.locator('button[data-a="hold"][data-i="0"][data-j="0"]').click();
  await expect(hold.locator('h2')).toHaveText('Wall handstand hold');
  await expect(hold.locator('.hs')).toHaveText('Série 1 sur 2 · 25 s');
  await expect(hold.locator('.hp')).toHaveText('Prépare-toi');
  await expect(digits).toHaveText('5');
  expect((await probed(page)).lock).toBe(1);
  await page.clock.runFor(5_000);
  await expect(hold).toHaveClass(/ph-hold/);
  await expect(hold.locator('.hp')).toHaveText('Tiens');
  await expect(digits).toHaveText('0:25');
  await expect(hold.locator('.go')).toHaveText('Stop');
  await page.clock.runFor(25_000);
  await expect(hold).toBeHidden();
  await expect(page.locator('#v-0-0')).toHaveValue('25');
  await expect(page.locator('#ex0 .set').nth(0)).toHaveClass(/done/);
  await expect(page.locator('#ex0 .set').nth(0).locator('button[data-a="hold"]')).toHaveCount(0);
  await expect(page.locator('#rest b')).toHaveText('1:00');
  expect((await probed(page)).vib).toEqual([[300, 120, 300]]);

  // Set 2 ends the rest. Start now skips the get-ready; Stop records the time held.
  await page.locator('button[data-a="hold"][data-i="0"][data-j="1"]').click();
  await expect(page.locator('#rest')).toBeHidden();
  await expect(hold.locator('.hs')).toHaveText('Série 2 sur 2 · 30 s');
  await hold.locator('button[data-a="hgo"]').click();
  await expect(digits).toHaveText('0:30');
  await page.clock.runFor(12_400);
  await expect(digits).toHaveText('0:18');
  await hold.locator('button[data-a="hstop"]').click();
  await expect(hold).toBeHidden();
  await expect(page.locator('#v-0-1')).toHaveValue('12');
  await expect(page.locator('#rest b')).toHaveText('1:00');

  // Android Back cancels a hold and records nothing.
  await page.locator('button[data-a="addset"][data-i="0"]').click();
  await page.locator('button[data-a="hold"][data-i="0"][data-j="2"]').click();
  await expect(hold).toBeVisible();
  await page.evaluate(() => history.back());
  await expect(hold).toBeHidden();
  await expect(page.locator('.ed-h b')).toHaveText('Cal push');
  await expect(page.locator('#v-0-2')).toHaveValue('');
  await expect(page.locator('#ex0 .set').nth(2)).not.toHaveClass(/done/);

  let before = gh.sessionPaths();
  await page.locator('button[data-a="finish"]').click();
  await page.locator('button[data-a="save"]').click();
  await expect(page.locator('#toast')).toContainText('Enregistré : Cal push · 2 séries');
  await page.clock.runFor(1_000);
  let path = await oneNewFile(gh, before);
  expect(gh.text(path)).toContain(
    '{ "name": "Wall handstand hold", "unit": "sec", "sets": [{ "sec": 25 }, { "sec": 12 }] }',
  );

  // A per-side hold runs once per side, with time to switch.
  await page.locator('button[data-a="pick"][data-t="Core"]').click();
  await page.locator('button[data-a="hold"][data-i="0"][data-j="0"]').click();
  await expect(hold.locator('.hs')).toHaveText('Série 1 sur 2 · 20 s de chaque côté');
  await expect(hold.locator('.hn')).toHaveText('Premier côté');
  await page.clock.runFor(25_000);
  await expect(hold.locator('.hp')).toHaveText('Change de côté');
  await expect(digits).toHaveText('5');
  await expect(hold.locator('.hn')).toHaveText('Ensuite, deuxième côté');
  await page.clock.runFor(5_000);
  await expect(hold.locator('.hp')).toHaveText('Tiens');
  await expect(hold.locator('.hn')).toHaveText('Deuxième côté');
  await page.clock.runFor(20_000);
  await expect(hold).toBeHidden();
  await expect(page.locator('#v-0-0')).toHaveValue('20');

  // A max hold is a stopwatch with the time to beat.
  await page.locator('button[data-a="hold"][data-i="1"][data-j="0"]').click();
  await expect(hold.locator('.hs')).toHaveText('Série 1 sur 2 · max · objectif 10 s');
  await hold.locator('button[data-a="hgo"]').click();
  await expect(digits).toHaveText('0:00');
  await page.clock.runFor(15_300);
  await expect(digits).toHaveText('0:15');
  await expect(hold.locator('.hn')).toHaveText('Objectif dépassé : continue');
  await hold.locator('button[data-a="hstop"]').click();
  await expect(page.locator('#v-1-0')).toHaveValue('15');
  // The end of the first Cal push set, the switch and end of the side plank, the L-sit goal.
  expect((await probed(page)).vib).toEqual([[300, 120, 300], [250], [300, 120, 300], [200, 100, 200]]);

  before = gh.sessionPaths();
  await page.locator('button[data-a="finish"]').click();
  await page.locator('button[data-a="save"]').click();
  await page.clock.runFor(1_000);
  path = await oneNewFile(gh, before);
  expect(gh.text(path)).toContain('{ "name": "Side plank", "unit": "sec", "sets": [{ "sec": 20 }] },');
  expect(gh.text(path)).toContain('{ "name": "L-sit", "unit": "sec", "sets": [{ "sec": 15 }] }');
  expect((await probed(page)).lock).toBe(0);
});

test('Settings turn the rest timer and the sound off and set the get-ready time', async ({ page }) => {
  await probe(page);
  await setup(page, { connect: true, clock: 'fake' });
  await page.clock.pauseAt(NOW.getTime() + 60_000);
  const pref = (k: string, v?: number) => page.locator(`button[data-a="pref"][data-k="${k}"]${v ? `[data-v="${v}"]` : ''}`);

  await page.locator('#nav button[data-v="set"]').click();
  await expect(pref('rest')).toHaveAttribute('aria-checked', 'true');
  await expect(pref('sound')).toHaveAttribute('aria-checked', 'true');
  await expect(pref('ready', 5)).toHaveClass(/on/);
  await pref('rest').click();
  await pref('sound').click();
  await pref('ready', 10).click();
  await expect(pref('rest')).toHaveAttribute('aria-checked', 'false');
  await expect(pref('ready', 10)).toHaveClass(/on/);
  await expect(pref('ready', 5)).not.toHaveClass(/on/);

  // Kept on the phone.
  await page.reload();
  await page.locator('#nav button[data-v="set"]').click();
  await expect(pref('rest')).toHaveAttribute('aria-checked', 'false');
  await expect(pref('sound')).toHaveAttribute('aria-checked', 'false');
  await expect(pref('ready', 10)).toHaveClass(/on/);

  await page.locator('#nav button[data-v="today"]').click();
  await page.locator('button[data-a="pick"][data-t="Cal push"]').click();
  await page.locator('button[data-a="tick"][data-i="1"][data-j="0"]').click();
  await expect(page.locator('#ex1 .set').nth(0)).toHaveClass(/done/);
  await expect(page.locator('#rest')).toBeHidden();

  await page.locator('button[data-a="hold"][data-i="0"][data-j="0"]').click();
  await expect(page.locator('#hold .hd')).toHaveText('10');
  // The second tap of a double tap on Start now lands on Stop: it is ignored.
  await page.locator('#hold button[data-a="hgo"]').dblclick();
  await expect(page.locator('#hold .hp')).toHaveText('Tiens');
  await page.clock.runFor(25_000);
  await expect(page.locator('#hold')).toBeHidden();
  await expect(page.locator('#v-0-0')).toHaveValue('25');
  await expect(page.locator('#rest')).toBeHidden();
  // Vibration without sound.
  const p = await probed(page);
  expect(p.vib).toEqual([[300, 120, 300]]);
  expect(p.beeps).toBe(0);
});
