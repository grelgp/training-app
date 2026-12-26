import { describe, expect, it } from 'vitest';
import { build, splitBlock, tick, tickRound } from '../../src/core/draft';
import type { Ctx, DEx, GymDraft } from '../../src/core/draft';
import {
  DEFAULT_REST,
  READY,
  adjustRest,
  dueCue,
  gainOf,
  heldSec,
  holdAt,
  holdCues,
  holdEnd,
  newHold,
  parseRest,
  recordHold,
  restAt,
  restCues,
  restFor,
  restName,
  skipReady,
  startRest,
  timerCues,
  untickRest,
  volumeOf,
} from '../../src/core/timer';
import { fixtureCoach, fixtureSessions } from '../support/fixtures';

const T = Date.UTC(2026, 11, 16, 17);
const ctx = (): Ctx => ({ coach: fixtureCoach(), S: fixtureSessions() });
const gymA = (): GymDraft => build(ctx(), 'Gym A', T, '2026-12-16');
const calPush = (): GymDraft => build(ctx(), 'Cal push', T, '2026-12-16');
const ex = (target: string, v: string, hv: string, rest = '60"'): DEx => ({
  name: 'Hold',
  unit: 'sec',
  target,
  rest,
  last: '',
  tip: '',
  sets: [{ kg: '', v, hk: '', hv, done: false }],
});
const s = (sec: number): number => T + sec * 1000;

describe('rest text', () => {
  it('reads the rest formats used in templates', () => {
    expect(parseRest("2'")).toEqual({ lo: 120, hi: 120 });
    expect(parseRest("2–3'")).toEqual({ lo: 120, hi: 180 });
    expect(parseRest('90"')).toEqual({ lo: 90, hi: 90 });
    expect(parseRest("60''")).toEqual({ lo: 60, hi: 60 });
    expect(parseRest("2' · 80% of the top set, 3–4 reps")).toEqual({ lo: 120, hi: 120 });
  });

  it('reads minutes and seconds written other ways', () => {
    expect(parseRest('1\'30"')).toEqual({ lo: 90, hi: 90 });
    expect(parseRest("1'30")).toEqual({ lo: 90, hi: 90 });
    expect(parseRest('1:30')).toEqual({ lo: 90, hi: 90 });
    expect(parseRest('2 min')).toEqual({ lo: 120, hi: 120 });
    expect(parseRest('1 min 30 s')).toEqual({ lo: 90, hi: 90 });
    expect(parseRest('90 s')).toEqual({ lo: 90, hi: 90 });
    expect(parseRest('45sec')).toEqual({ lo: 45, hi: 45 });
    expect(parseRest('1.5 min')).toEqual({ lo: 90, hi: 90 });
    expect(parseRest('2’')).toEqual({ lo: 120, hi: 120 });
    expect(parseRest('90″')).toEqual({ lo: 90, hi: 90 });
    expect(parseRest('2-3 min')).toEqual({ lo: 120, hi: 180 });
    expect(parseRest('60–90"')).toEqual({ lo: 60, hi: 90 });
    expect(parseRest('90" – 2\'')).toEqual({ lo: 90, hi: 120 });
    expect(parseRest('90 to 120 s')).toEqual({ lo: 90, hi: 120 });
  });

  it('takes a bare number under 10 as minutes, else seconds', () => {
    expect(parseRest('3')).toEqual({ lo: 180, hi: 180 });
    expect(parseRest('90')).toEqual({ lo: 90, hi: 90 });
    expect(parseRest('2–3')).toEqual({ lo: 120, hi: 180 });
  });

  it('gives no time for text without one', () => {
    expect(parseRest('superset with push-ups')).toBeNull();
    expect(parseRest('other side straight away')).toBeNull();
    expect(parseRest('')).toBeNull();
    expect(parseRest('3 sets')).toBeNull();
    expect(parseRest("0'")).toBeNull();
    expect(parseRest("90'")).toBeNull();
  });

  it('uses the rest set during the workout, the template, or 90 s when the template has none', () => {
    const d = gymA();
    const [bench, row, , curl] = d.ex as [DEx, DEx, DEx, DEx];
    expect(restFor(bench)).toBe(120);
    expect(restFor(row)).toBe(90);
    expect(curl.rest).toBe('');
    expect(restFor(curl)).toBe(DEFAULT_REST);
    bench.restSec = 150;
    expect(restFor(bench)).toBe(150);
    expect(restFor({ ...row, rest: 'other side straight away' })).toBeNull();
    // A superset's exercise left on its own rests like any other.
    expect(restFor({ ...row, rest: 'superset with face pulls' })).toBe(DEFAULT_REST);
  });
});

describe('rest timer', () => {
  it('starts when a set is ticked, with the exercise rest', () => {
    const d = gymA();
    tick(d, 0, 0, false, T);
    expect(startRest(d, 0, 0, T)).toEqual({ i: 0, j: 0, name: 'Bench press', from: T, end: s(120) });
    expect(restAt(d.rest!, s(30))).toEqual({ left: 90, over: false, frac: 0.25 });
    expect(restAt(d.rest!, s(125))).toMatchObject({ left: -5, over: true, frac: 1 });
  });

  it('clears instead for a rest without a time, after the last set, and when editing', () => {
    const d = gymA();
    startRest(d, 0, 0, T);
    d.ex[1]!.rest = 'other side straight away';
    expect(startRest(d, 1, 0, T)).toBeNull();
    expect(d.rest).toBeNull();

    for (const [i, e] of d.ex.entries()) e.sets.forEach((_x, j) => tick(d, i, j, true, T));
    expect(startRest(d, 0, 3, T)).toBeNull();

    const e = gymA();
    e.editing = true;
    expect(startRest(e, 0, 0, T)).toBeNull();
  });

  it('− and + change this rest and the next ones of the same exercise', () => {
    const d = gymA();
    startRest(d, 0, 0, T);
    adjustRest(d, 15, s(10));
    expect(d.rest!.end).toBe(s(135));
    expect(d.ex[0]!.restSec).toBe(135);
    adjustRest(d, -15, s(10));
    adjustRest(d, -15, s(10));
    expect(d.rest!.end).toBe(s(105));
    expect(restFor(d.ex[0]!)).toBe(105);
    expect(startRest(d, 0, 1, s(200))!.end).toBe(s(305));
    expect(restFor(d.ex[1]!)).toBe(90);
  });

  it('− never goes below now, and the shortest kept length is 15 s', () => {
    const d = gymA();
    startRest(d, 0, 0, T);
    adjustRest(d, -15, s(5));
    for (let k = 0; k < 8; k++) adjustRest(d, -15, s(5));
    expect(d.rest!.end).toBe(s(5));
    expect(d.ex[0]!.restSec).toBe(15);
    adjustRest(d, 15, s(6));
    expect(d.rest!.end).toBe(s(5));
  });

  it('follows its exercise when one above it is removed', () => {
    const d = gymA();
    startRest(d, 1, 0, T);
    d.ex.splice(0, 1);
    adjustRest(d, 15, s(1));
    expect(d.ex[0]!.name).toBe('Seated row');
    expect(d.ex[0]!.restSec).toBe(105);
  });

  it('is cancelled by unticking the set that started it, not another one', () => {
    const d = gymA();
    startRest(d, 0, 1, T);
    untickRest(d, 0, 0);
    untickRest(d, 1, 1);
    expect(d.rest).not.toBeNull();
    untickRest(d, 0, 1);
    expect(d.rest).toBeNull();
  });

  it('starts once a superset\'s round is done, with the rest of its last exercise', () => {
    const d = gymA();
    Object.assign(d.ex[1]!, { ss: 1, rest: 'superset with face pulls' });
    Object.assign(d.ex[2]!, { ss: 1 });
    tick(d, 1, 0, true, T);
    expect(startRest(d, 1, 0, T)).toBeNull();
    tickRound(d, 1, 0, T);
    expect(startRest(d, 1, 0, T)).toEqual({ i: 2, j: 0, name: 'Face pull', from: T, end: s(60) });
    expect(restName(d, d.rest!)).toBe('Seated row + Face pull');

    // + changes the rest of the next rounds too; split, each exercise goes its own way.
    adjustRest(d, 15, s(1));
    tickRound(d, 1, 1, T);
    expect(startRest(d, 1, 1, T)!.end).toBe(s(75));
    splitBlock(d, 1, true);
    expect(restName(d, d.rest!)).toBe('Face pull');
    splitBlock(d, 1, false);

    // Unticking another round leaves it; unticking its own cancels it.
    untickRest(d, 1, 0);
    expect(d.rest).not.toBeNull();
    untickRest(d, 1, 1);
    expect(d.rest).toBeNull();
  });

  it('beeps on the last three seconds and at the end', () => {
    const d = gymA();
    const r = startRest(d, 2, 0, T)!;
    expect(restCues(r)).toEqual([
      [s(57), 'tick'],
      [s(58), 'tick'],
      [s(59), 'tick'],
      [s(60), 'end'],
    ]);
  });
});

describe('hold timer', () => {
  it('ending a superset\'s round ticks the whole round; before its end, only its own set', () => {
    const d = gymA();
    Object.assign(d.ex[1]!, { ss: 1, rest: 'superset with face pulls' });
    Object.assign(d.ex[2]!, { ss: 1, unit: 'sec' });
    expect(recordHold(d, newHold(d.ex[2]!, 2, 0, T), 20, s(30), true)).toBe(true);
    expect(d.ex[1]!.sets[0]).toMatchObject({ kg: '40', v: '10', done: true });
    expect(d.ex[2]!.sets[0]).toMatchObject({ v: '20', done: true });
    expect(d.rest).toMatchObject({ i: 2, j: 0, from: s(30), end: s(90) });
    recordHold(d, newHold(d.ex[1]!, 1, 1, T), 12, s(120), true);
    expect(d.ex[1]!.sets[1]!.done).toBe(true);
    expect(d.ex[2]!.sets[1]!.done).toBe(false);
    expect(d.rest).toBeNull();
  });

  it('counts down from the typed time, else the hint', () => {
    const d = calPush();
    const e = d.ex[0]!;
    expect(e.target).toBe('2 × 30');
    expect(newHold(e, 0, 0, T)).toEqual({ i: 0, j: 0, name: 'Wall handstand hold', mode: 'down', goal: 25, sides: 1, ready: READY, t0: T });
    e.sets[0]!.v = '32';
    expect(newHold(e, 0, 0, T)).toMatchObject({ mode: 'down', goal: 32 });
  });

  it('is a stopwatch for max holds and sets without a time', () => {
    expect(newHold(ex('5 × max', '', '20'), 0, 0, T)).toMatchObject({ mode: 'up', goal: 20, sides: 1 });
    expect(newHold(ex('', '', ''), 0, 0, T)).toMatchObject({ mode: 'up', goal: 0 });
  });

  it('runs once per side for per-side targets', () => {
    expect(newHold(ex('3 × 25–40/side', '', '30'), 0, 0, T)).toMatchObject({ mode: 'down', goal: 30, sides: 2 });
    expect(newHold(ex('3 × 20 each side', '', '20'), 0, 0, T).sides).toBe(2);
    expect(newHold(ex('3 × 8/leg', '', '8'), 0, 0, T).sides).toBe(2);
    expect(newHold(ex('3 × 30–45/côté', '', '30'), 0, 0, T).sides).toBe(2);
    expect(newHold(ex('3 × 8/jambe', '', '8'), 0, 0, T).sides).toBe(2);
    expect(newHold(ex('3 × 20 par côté', '', '20'), 0, 0, T).sides).toBe(2);
    expect(newHold(ex('3 × 30', '', '30'), 0, 0, T).sides).toBe(1);
    expect(newHold(ex('3 × 25–40', '', '30'), 0, 0, T).sides).toBe(1);
  });

  it('goes through get ready, hold and done', () => {
    const h = newHold(ex('3 × 30', '', '30'), 0, 0, T);
    expect(holdAt(h, s(1))).toEqual({ phase: 'ready', side: 1, left: READY - 1, held: 0 });
    expect(holdAt(h, s(15))).toEqual({ phase: 'hold', side: 1, left: 20, held: 10 });
    expect(holdAt(h, s(35))).toEqual({ phase: 'done', side: 1, left: 0, held: 30 });
    expect(holdEnd(h)).toBe(s(35));
  });

  it('switches sides in the middle of a per-side hold', () => {
    const h = newHold(ex('3 × 30/side', '', '30'), 0, 0, T);
    expect(holdAt(h, s(34))).toMatchObject({ phase: 'hold', side: 1, held: 29 });
    expect(holdAt(h, s(37))).toMatchObject({ phase: 'switch', side: 2, left: 3 });
    expect(holdAt(h, s(45))).toMatchObject({ phase: 'hold', side: 2, held: 5 });
    expect(holdAt(h, s(70))).toMatchObject({ phase: 'done', side: 2 });
    expect(holdEnd(h)).toBe(s(70));
  });

  it('takes the get-ready time from Settings; switching sides stays 5 s', () => {
    const h = newHold(ex('3 × 30/side', '', '30'), 0, 0, T, 10);
    expect(holdAt(h, s(9))).toMatchObject({ phase: 'ready', left: 1 });
    expect(holdAt(h, s(41))).toMatchObject({ phase: 'switch', left: 4 });
    expect(holdEnd(h)).toBe(s(75));
    const quick = newHold(ex('3 × 10', '', '10'), 0, 0, T, 3);
    expect(holdCues(quick).map(([t, k]) => [(t - T) / 1000, k]).slice(0, 3)).toEqual([
      [1, 'tick'],
      [2, 'tick'],
      [3, 'go'],
    ]);
  });

  it('keeps counting a stopwatch past its goal', () => {
    const h = newHold(ex('5 × max', '', '20'), 0, 0, T);
    expect(holdAt(h, s(30))).toEqual({ phase: 'hold', side: 1, left: -5, held: 25 });
    expect(heldSec(h, s(30.9))).toBe(25);
  });

  it('"Start now" skips the rest of a get-ready or switch countdown', () => {
    const h = newHold(ex('3 × 30/side', '', '30'), 0, 0, T);
    skipReady(h, s(2));
    expect(holdAt(h, s(2))).toMatchObject({ phase: 'hold', side: 1, held: 0 });
    skipReady(h, s(10));
    expect(holdAt(h, s(10))).toMatchObject({ phase: 'hold', held: 8 });
    skipReady(h, s(33));
    expect(holdAt(h, s(33))).toMatchObject({ phase: 'hold', side: 2, held: 0 });
  });

  it('records the time held when stopped by hand, the weaker side for per-side holds', () => {
    const h = newHold(ex('3 × 30/side', '', '30'), 0, 0, T);
    expect(heldSec(h, s(3))).toBe(0);
    expect(heldSec(h, s(23.7))).toBe(18);
    expect(heldSec(h, s(37))).toBe(30);
    expect(heldSec(h, s(52.2))).toBe(12);
  });

  it('beeps 3, 2, 1, go, then 3, 2, 1 before switching and at the end', () => {
    const h = newHold(ex('3 × 10 per side', '', '10'), 0, 0, T);
    expect(holdCues(h).map(([t, k]) => [(t - T) / 1000, k])).toEqual([
      [2, 'tick'],
      [3, 'tick'],
      [4, 'tick'],
      [5, 'go'],
      [12, 'tick'],
      [13, 'tick'],
      [14, 'tick'],
      [15, 'switch'],
      [17, 'tick'],
      [18, 'tick'],
      [19, 'tick'],
      [20, 'go'],
      [27, 'tick'],
      [28, 'tick'],
      [29, 'tick'],
      [30, 'end'],
    ]);
    const up = newHold(ex('5 × max', '', '20'), 0, 0, T);
    expect(holdCues(up).slice(-2).map(([t, k]) => [(t - T) / 1000, k])).toEqual([
      [5, 'go'],
      [25, 'goal'],
    ]);
  });

  it('plays the latest cue since the last check, and none that is stale', () => {
    const c = holdCues(newHold(ex('3 × 10', '', '10'), 0, 0, T));
    expect(dueCue(c, s(1.9), s(2.1))).toBe('tick');
    expect(dueCue(c, s(2.1), s(2.9))).toBeNull();
    expect(dueCue(c, s(1), s(5.2))).toBe('go');
    expect(dueCue(c, s(1), s(17))).toBeNull();
    expect(dueCue(c, s(14.9), s(15.1))).toBe('end');
  });

  it('records the time in the set, ticks it and starts the rest from the end of the hold', () => {
    const d = calPush();
    const h = newHold(d.ex[0]!, 0, 0, T);
    expect(recordHold(d, h, 25, holdEnd(h), true)).toBe(true);
    expect(d.ex[0]!.sets[0]).toMatchObject({ v: '25', done: true });
    expect(d.lastTick).toBe(s(30));
    expect(d.rest).toEqual({ i: 0, j: 0, name: 'Wall handstand hold', from: s(30), end: s(90) });

    const h2 = newHold(d.ex[0]!, 0, 1, T);
    expect(recordHold(d, h2, 0, T, true)).toBe(false);
    d.ex.splice(0, 1);
    expect(recordHold(d, h2, 20, T, true)).toBe(false);
  });
});

describe('volume', () => {
  it('keeps a step of the slider, and the default for anything else', () => {
    expect([10, 40, 100].map(volumeOf)).toEqual([10, 40, 100]);
    expect([0, -5, 44, 250].map(volumeOf)).toEqual([10, 10, 40, 100]);
    expect([undefined, null, '50', NaN].map(volumeOf)).toEqual([70, 70, 70, 70]);
  });

  it('is as loud as before by default, and never clips', () => {
    expect(gainOf(volumeOf(undefined))).toBeCloseTo(0.5, 1);
    expect(gainOf(100)).toBe(1);
    expect(gainOf(10)).toBeGreaterThan(0.0001);
  });
});

describe('timerCues', () => {
  const at = (d: GymDraft | null, h: ReturnType<typeof newHold> | null, rest = true): [number, string][] =>
    timerCues(d, h, rest).map(([t, k]) => [(t - T) / 1000, k]);
  const holds = (target: string, v: string): GymDraft => {
    const d = gymA(),
      e = ex(target, v, '');
    e.sets.push({ ...(e.sets[0] as DEx['sets'][number]) });
    d.ex = [e];
    return d;
  };

  it('is the running rest, or nothing', () => {
    const d = gymA();
    expect(at(null, null)).toEqual([]);
    expect(at(d, null)).toEqual([]);
    tick(d, 0, 0, true, T);
    const r = startRest(d, 0, 0, T);
    expect(r).not.toBeNull();
    expect(timerCues(d, null, true)).toEqual(r && restCues(r));
  });

  it('is a countdown hold, then the rest it will start, which is the one it does start', () => {
    const d = holds('3 × 10', '10'),
      h = newHold(d.ex[0] as DEx, 0, 0, T),
      before = structuredClone(d);
    expect(at(d, h).slice(-5)).toEqual([
      [15, 'end'],
      [72, 'tick'],
      [73, 'tick'],
      [74, 'tick'],
      [75, 'end'],
    ]);
    expect(d).toEqual(before);
    const planned = timerCues(d, h, true).filter(([t]) => t > holdEnd(h));
    recordHold(d, h, h.goal, holdEnd(h), true);
    expect(timerCues(d, null, true)).toEqual(planned);
  });

  it('stops at the hold with the rest timer off, for a stopwatch and on the last set', () => {
    const d = holds('3 × 10', '10'),
      h = newHold(d.ex[0] as DEx, 0, 0, T);
    expect(timerCues(d, h, false)).toEqual(holdCues(h));
    const m = holds('max', '10'),
      up = newHold(m.ex[0] as DEx, 0, 0, T);
    expect(timerCues(m, up, true)).toEqual(holdCues(up));
    tick(d, 0, 1, true, T);
    expect(timerCues(d, h, true)).toEqual(holdCues(h));
  });
});
