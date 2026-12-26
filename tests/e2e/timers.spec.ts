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
  /** The wave of each beep, and the loudest gain asked for since the last reset. */
  waves: string[];
  peak: number;
  /** Each beep's start, in seconds from when it was asked for, and whether it was called off since. */
  sched: { at: number; off: boolean }[];
  /** Screen wake locks held. */
  lock: number;
}

async function probe(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const p: Probe = { vib: [], beeps: 0, waves: [], peak: 0, sched: [], lock: 0 };
    (window as unknown as { __probe: Probe }).__probe = p;
    navigator.vibrate = ((v: number | Iterable<number>) => {
      p.vib.push(typeof v === 'number' ? [v] : [...v]);
      return true;
    }) as Navigator['vibrate'];
    const osc = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function (this: AudioContext) {
      p.beeps++;
      const o = osc.call(this),
        start = o.start,
        off = o.disconnect.bind(o) as () => void;
      let n: Probe['sched'][number] | null = null;
      o.start = (at?: number) => {
        p.waves.push(o.type);
        n = { at: (at ?? 0) - this.currentTime, off: false };
        p.sched.push(n);
        start.call(o, at);
      };
      o.disconnect = (() => {
        if (n) n.off = true;
        off();
      }) as AudioNode['disconnect'];
      return o;
    };
    const ramp = AudioParam.prototype.exponentialRampToValueAtTime;
    AudioParam.prototype.exponentialRampToValueAtTime = function (this: AudioParam, v: number, at: number) {
      p.peak = Math.max(p.peak, v);
      return ramp.call(this, v, at);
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

test('a superset: one tick per round for both exercises, then the rest; split and put back', async ({ page }) => {
  await probe(page);
  const { gh } = await setup(page, { clock: 'fake' });
  const coach = JSON.parse(gh.text('coach.json') ?? '{}');
  coach.templates['Gym D'] = {
    kind: 'gym',
    sub: 'Superset',
    ex: [
      ['Calf raise', 3, '15', 'superset with leg raises'],
      ['Leg raise', 3, '10', '75"'],
      ['Leg extension', 1, '12', 'superset with the hang'],
      ['Dead hang', 2, '20', '60"', 'sec'],
    ],
  };
  coach.next['Gym D|Calf raise'] = { sets: 3, kg: 10, reps: 15 };
  gh.write('coach.json', JSON.stringify(coach, null, 2) + '\n');
  await connect(page, gh);
  await page.clock.pauseAt(NOW.getTime() + 60_000);
  const rest = page.locator('#rest'),
    round = (i: number, j: number) => page.locator(`button[data-a="round"][data-i="${i}"][data-j="${j}"]`);

  await page.locator('button[data-a="pick"][data-t="Gym D"]').click();
  await expect(page.locator('#exs .ex')).toHaveCount(2);
  await expect(page.locator('#ex0 .ss-h small')).toHaveText('enchaînés, repos 75"');
  await expect(page.locator('#ex0 h3')).toHaveText(['A Calf raise', 'B Leg raise']);
  await expect(page.locator('#ex0 .rnd .tk')).toHaveCount(3);

  // One tick: both sets are done and the rest starts.
  await round(0, 0).click();
  await expect(page.locator('#kg-0-0')).toHaveValue('10');
  await expect(page.locator('#v-0-0')).toHaveValue('15');
  await expect(page.locator('#v-1-0')).toHaveValue('10');
  await expect(round(0, 0)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#setc')).toHaveText('2 séries faites sur 9');
  await expect(rest.locator('small')).toHaveText('Repos · Calf raise + Leg raise');
  await expect(rest.locator('b')).toHaveText('1:15');

  // + changes the rest of the superset. A second tap unticks the round and cancels its rest.
  await rest.locator('[data-a="radj"][data-v="15"]').click();
  await expect(page.locator('#ex0 .ss-h small')).toHaveText('enchaînés, repos 1:30');
  await round(0, 0).click();
  await expect(page.locator('#setc')).toHaveText('0 série faite sur 9');
  await expect(rest).toBeHidden();
  await round(0, 0).click();
  await page.locator('#v-1-1').fill('8');
  await round(0, 1).click();
  await expect(rest.locator('b')).toHaveText('1:30');

  // Split (a machine is taken): each exercise ticks on its own again. Put back, the ticks are kept.
  await page.locator('button[data-a="sssplit"][data-i="0"]').click();
  await expect(page.locator('#exs .ex')).toHaveCount(3);
  await page.locator('button[data-a="tick"][data-i="0"][data-j="2"]').click();
  await expect(rest.locator('small')).toHaveText('Repos · Calf raise');
  await page.locator('button[data-a="ssjoin"][data-i="0"]').click();
  await expect(page.locator('#exs .ex')).toHaveCount(2);
  await expect(round(0, 1)).toHaveAttribute('aria-pressed', 'true');
  await expect(round(0, 2)).toHaveAttribute('aria-pressed', 'false');

  // A hold that ends the round ticks the round. Round 2 has only the hang.
  await page.locator('button[data-a="hold"][data-i="3"][data-j="0"]').click();
  await page.locator('#hold button[data-a="hgo"]').click();
  await page.clock.runFor(20_000);
  await expect(page.locator('#hold')).toBeHidden();
  await expect(page.locator('#v-2-0')).toHaveValue('12');
  await expect(round(2, 0)).toHaveAttribute('aria-pressed', 'true');
  await expect(rest.locator('b')).toHaveText('1:00');
  await round(2, 1).click();

  const before = gh.sessionPaths();
  await page.locator('button[data-a="finish"]').click();
  await page.locator('button[data-a="save"]').click();
  await page.clock.runFor(1_000);
  const path = await oneNewFile(gh, before);
  expect(gh.text(path)).toContain(`  "ex": [
    { "name": "Calf raise", "unit": "reps", "sets": [{ "kg": 10, "reps": 15 }, { "kg": 10, "reps": 15 }, { "kg": 10, "reps": 15 }] },
    { "name": "Leg raise", "unit": "reps", "sets": [{ "reps": 10 }, { "reps": 8 }] },
    { "name": "Leg extension", "unit": "reps", "sets": [{ "reps": 12 }] },
    { "name": "Dead hang", "unit": "sec", "sets": [{ "sec": 20 }, { "sec": 20 }] }
  ],
`);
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

test('Settings change the volume and the type of beep, play them, and the timers use them', async ({ page }) => {
  await probe(page);
  await setup(page, { connect: true, clock: 'fake' });
  await page.clock.pauseAt(NOW.getTime() + 60_000);
  const reset = () =>
    page.evaluate(() => Object.assign((window as unknown as { __probe: Probe }).__probe, { vib: [], waves: [], peak: 0 }));
  const vol = page.locator('#t-vol'),
    tone = (v: string) => page.locator(`button[data-a="pref"][data-k="tone"][data-v="${v}"]`);

  await page.locator('#nav button[data-v="set"]').click();
  await expect(vol).toHaveValue('70');
  await expect(tone('classic')).toHaveAttribute('aria-checked', 'true');
  await tone('sharp').click();
  await expect(tone('sharp')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(async () => (await probed(page)).waves).toEqual(['square', 'square', 'square']);
  expect((await probed(page)).peak).toBeCloseTo(0.49);

  await reset();
  await vol.fill('30');
  await expect(page.locator('#t-volv')).toHaveText('30 %');
  await vol.dispatchEvent('change');
  await expect.poll(async () => (await probed(page)).peak).toBeCloseTo(0.09);
  // Trying a sound doesn't vibrate.
  expect((await probed(page)).vib).toEqual([]);

  // Nothing to set while the sound is off; kept on the phone.
  await page.locator('button[data-a="pref"][data-k="sound"]').click();
  await expect(vol).toHaveCount(0);
  await expect(tone('sharp')).toHaveCount(0);
  await page.locator('button[data-a="pref"][data-k="sound"]').click();
  await expect(vol).toHaveValue('30');
  // The write to the phone's storage finishes just after the screen changes.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const name = (await indexedDB.databases())[0]?.name ?? '';
        return new Promise((ok) => {
          const r = indexedDB.open(name);
          r.onsuccess = () => {
            const g = r.result.transaction('kv').objectStore('kv').get('timers');
            g.onsuccess = () => {
              r.result.close();
              ok(g.result);
            };
          };
        });
      }),
    )
    .toMatchObject({ sound: true, volume: 30, tone: 'sharp' });
  await page.reload();
  await page.locator('#nav button[data-v="set"]').click();
  await expect(vol).toHaveValue('30');
  await expect(tone('sharp')).toHaveAttribute('aria-checked', 'true');

  await page.locator('#nav button[data-v="today"]').click();
  await page.locator('button[data-a="pick"][data-t="Cal push"]').click();
  await page.locator('button[data-a="hold"][data-i="0"][data-j="0"]').click();
  await page.locator('#hold button[data-a="hgo"]').click();
  // Start now, then the beeps queued for the hold.
  await expect.poll(async () => (await probed(page)).waves.length).toBeGreaterThan(0);
  expect(new Set((await probed(page)).waves)).toEqual(new Set(['square']));
  expect((await probed(page)).peak).toBeCloseTo(0.09);
});

/** When the queued beeps that were not called off start, in seconds. */
const toCome = async (page: Page): Promise<number[]> => (await probed(page)).sched.filter((n) => !n.off).map((n) => n.at);

test('all the beeps of a timer are queued when it starts, for when the app is in the background', async ({ page }) => {
  await probe(page);
  await setup(page, { connect: true, clock: 'fake' });
  await page.clock.pauseAt(NOW.getTime() + 60_000);
  await page.locator('button[data-a="pick"][data-t="Gym A"]').click();

  // 3, 2, 1 and the three notes of the end, before the page's clock has got anywhere near.
  await page.locator('button[data-a="tick"][data-i="0"][data-j="0"]').click();
  await expect
    .poll(async () => {
      await page.clock.runFor(250);
      return (await toCome(page)).length;
    })
    .toBe(6);
  const [a = 0, ...rest] = await toCome(page);
  expect(a).toBeGreaterThan(100);
  expect(a).toBeLessThanOrEqual(117);
  expect(rest.map((n) => n - a)).toEqual([1, 2, 3, 3.28, 3.56].map((n) => expect.closeTo(n, 1)));

  // +15 queues them again, 15 s later; Skip calls them off.
  await page.locator('#rest [data-a="radj"][data-v="15"]').click();
  const later = await toCome(page);
  expect(later).toHaveLength(6);
  expect((later[0] ?? 0) - a).toBeGreaterThan(5);
  await page.locator('#rest [data-a="rskip"]').click();
  expect(await toCome(page)).toEqual([]);
  await expect(page.locator('button[data-k="bg"]')).toHaveCount(0);
});

test('iPhone: sound in the background is a choice that claims the audio', async ({ page }) => {
  await probe(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'audioSession', { value: { type: 'auto' } });
  });
  await setup(page, { connect: true, clock: 'fake' });
  const type = () => page.evaluate(() => navigator.audioSession?.type),
    bg = page.locator('button[data-a="pref"][data-k="bg"]');
  await page.locator('#nav button[data-v="set"]').click();
  await expect(bg).toHaveAttribute('aria-checked', 'false');
  await page.locator('button[data-a="pref"][data-k="tone"][data-v="soft"]').click();
  expect(await type()).toBe('auto');
  await bg.click();
  await expect(bg).toHaveAttribute('aria-checked', 'true');
  expect(await type()).toBe('playback');
  await bg.click();
  expect(await type()).toBe('auto');
});
