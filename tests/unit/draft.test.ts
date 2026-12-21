import { beforeAll, describe, expect, it } from 'vitest';
import { setLang } from '../../src/core/i18n';
import {
  addSet,
  build,
  buildRun,
  bump,
  counts,
  cycleUnit,
  draftFrom,
  extraNames,
  guessUnit,
  mkEx,
  paceInfo,
  removeSet,
  runMinDefault,
  tick,
  typeValue,
} from '../../src/core/draft';
import type { Ctx, GymDraft, RunDraft } from '../../src/core/draft';
import { normalizeCoach } from '../../src/core/coach';
import { gymSession } from '../../src/core/save';
import { coachText, fixtureCoach, fixtureSessions } from '../support/fixtures';

// These tests check the English wording; i18n.test.ts checks French, the default.
beforeAll(() => {
  setLang('en');
});

const ctx = (): Ctx => ({ coach: fixtureCoach(), S: fixtureSessions() });
const def = (c: Ctx, tpl: string, name: string) => c.coach.templates[tpl]?.ex.find((d) => d[0] === name) ?? null;
const hints = (e: { sets: { hk: string; hv: string }[] }) => e.sets.map((s) => [s.hk, s.hv]);

describe('hint priority', () => {
  it('uses coach.next first: sets, weight, reps and the note', () => {
    const c = ctx();
    const e = mkEx(c, 'Bench press', def(c, 'Gym A', 'Bench press'), 'Gym A');
    expect(hints(e)).toEqual([
      ['52.5', '5'],
      ['52.5', '5'],
      ['52.5', '5'],
      ['52.5', '5'],
    ]);
    expect(e.tip).toBe('Claude: Add 2.5 kg, keep 5 reps.');
    expect(e.last).toBe('Mon 7 Dec: 50×5 ×3');
    expect(e.target).toBe('3 × 5');
    expect(e.rest).toBe("2'");
  });

  it('then the last session of the same template, set by set', () => {
    const c = ctx();
    const e = mkEx(c, 'Seated row', def(c, 'Gym A', 'Seated row'), 'Gym A');
    expect(hints(e)).toEqual([
      ['40', '10'],
      ['40', '10'],
      ['40', '9'],
    ]);
    expect(e.tip).toBe('');
  });

  it('then the template target, when there is no history', () => {
    const c = ctx();
    const e = mkEx(c, 'Back squat', def(c, 'Gym B', 'Back squat'), 'Gym B');
    expect(hints(e)).toEqual([
      ['', '6'],
      ['', '6'],
      ['', '6'],
    ]);
    expect(e.tip).toBe('Claude: First squat day: pick a weight you could lift 10 times.');
    expect(e.last).toBe('');
  });

  it('mixes sources field by field: next weight, last reps', () => {
    const c = ctx();
    const e = mkEx(c, 'Leg curl', def(c, 'Gym B', 'Leg curl'), 'Gym B');
    expect(hints(e)).toEqual([
      ['30', '12'],
      ['30', '12'],
    ]);
  });

  it('keeps the unit from the template and the added weight in calisthenics', () => {
    const c = ctx();
    const carry = mkEx(c, "Farmer's carry", def(c, 'Gym B', "Farmer's carry"), 'Gym B');
    expect(carry.unit).toBe('m');
    expect(hints(carry)).toEqual([
      ['24', '30'],
      ['24', '30'],
    ]);
    const dip = mkEx(c, 'Dip', def(c, 'Cal push', 'Dip'), 'Cal push');
    expect(hints(dip)).toEqual([
      ['5', '6'],
      ['', '8'],
      ['', '8'],
    ]);
  });

  it('shows another template\'s last session but takes no hints from it', () => {
    const c = ctx();
    const e = mkEx(c, 'Dip', null, 'Gym A');
    expect(e.last).toBe('(Cal push) Fri 11 Dec: +5×6, BW×8 ×2');
    expect(hints(e)).toEqual([
      ['', ''],
      ['', ''],
      ['', ''],
    ]);
  });

  it('suggests +2.5 kg when every rep was done last time', () => {
    const c = ctx();
    expect(mkEx(c, 'Face pull', def(c, 'Gym A', 'Face pull'), 'Gym A').tip).toBe('All reps done last time: try +2.5 kg');
  });

  it('caps coach.next sets at 10 and has at least one set', () => {
    const raw = JSON.parse(coachText());
    raw.next['Gym A|Seated row'] = { sets: 40 };
    const c: Ctx = { coach: normalizeCoach(raw), S: fixtureSessions() };
    expect(mkEx(c, 'Seated row', def(c, 'Gym A', 'Seated row'), 'Gym A').sets).toHaveLength(10);
    expect(mkEx({ ...c, S: [] }, 'Anything', null, 'Free').sets).toHaveLength(3);
  });

  it('builds a workout from its template plus extra exercises from its last session', () => {
    const c = ctx();
    const d = build(c, 'Gym A', Date.UTC(2026, 11, 16, 9), '2026-12-16');
    expect(d.ex.map((e) => e.name)).toEqual(['Bench press', 'Seated row', 'Face pull', 'Biceps curl']);
    expect(hints(d.ex[3]!)).toEqual([
      ['12', '10'],
      ['12', '10'],
    ]);
    expect(d.kind).toBe('gym');
    expect(d.editing).toBe(false);
    expect(build(c, 'Cal push').kind).toBe('cal');
  });

  it('guesses units from exercise names', () => {
    expect(guessUnit('Plank')).toBe('sec');
    expect(guessUnit('Handstand balance')).toBe('sec');
    expect(guessUnit('Handstand push-up')).toBe('reps');
    expect(guessUnit('Sled push')).toBe('m');
    expect(guessUnit('Dead hang')).toBe('sec');
    expect(guessUnit('Dip')).toBe('reps');
  });

  it('guesses units from French names too', () => {
    expect(guessUnit('Gainage')).toBe('sec');
    expect(guessUnit('Suspension passive')).toBe('sec');
    expect(guessUnit('Équilibre sur les mains')).toBe('sec');
    expect(guessUnit('Rotation externe isométrique')).toBe('sec');
    expect(guessUnit('Inclinaison planche')).toBe('sec');
    expect(guessUnit('Pompes pseudo-planche')).toBe('reps');
    expect(guessUnit('Pompes en équilibre')).toBe('reps');
    expect(guessUnit('Marche du fermier')).toBe('m');
    expect(guessUnit('Traîneau poussé')).toBe('m');
    expect(guessUnit('Fentes marchées')).toBe('reps');
    expect(guessUnit('Tractions')).toBe('reps');
  });

  it('suggests exercise names in the app language', () => {
    try {
      setLang('fr');
      expect(extraNames()).toContain('Tractions');
      expect(extraNames()).not.toContain('Pull-up');
      setLang('en');
      expect(extraNames()).toContain('Pull-up');
    } finally {
      setLang('en');
    }
  });
});

describe('editing sets', () => {
  const draft = (): GymDraft => build(ctx(), 'Gym A', Date.UTC(2026, 11, 16, 9), '2026-12-16');

  it('fills an empty set from its hint when ticked', () => {
    const d = draft();
    expect(tick(d, 0, 0, false, 1000)).toBe(true);
    expect(d.ex[0]!.sets[0]).toMatchObject({ kg: '52.5', v: '5', done: true });
    expect(d.lastTick).toBe(1000);
    expect(tick(d, 0, 0)).toBe(true);
    expect(d.ex[0]!.sets[0]!.done).toBe(false);
  });

  it('fills from the set above when there is no hint, and refuses a set with no count', () => {
    const d = build({ coach: fixtureCoach(), S: [] }, 'Free');
    d.ex.push({ name: 'Dip', unit: 'reps', target: '', rest: '', last: '', tip: '', sets: [] });
    const e = d.ex[0]!;
    for (let k = 0; k < 2; k++) addSet(e);
    expect(tick(d, 0, 0)).toBe(false);
    e.sets[0]!.kg = '10';
    e.sets[0]!.v = '8';
    expect(tick(d, 0, 0)).toBe(true);
    expect(tick(d, 0, 1)).toBe(true);
    expect(e.sets[1]).toMatchObject({ kg: '10', v: '8', done: true });
  });

  it('makes a typed value the hint of the following empty sets', () => {
    const d = draft();
    const e = d.ex[1]!;
    e.sets[2]!.v = '7';
    expect(typeValue(e, 0, 'kg', '45')).toEqual([1, 2]);
    expect(typeValue(e, 0, 'v', '9')).toEqual([1]);
    expect(e.sets.map((s) => [s.kg, s.hk, s.v, s.hv])).toEqual([
      ['45', '40', '9', '10'],
      ['', '45', '', '9'],
      ['', '45', '7', '9'],
    ]);
    expect(typeValue(e, 0, 'kg', '')).toEqual([]);
  });

  it('adds, removes and bumps sets, and cycles the unit', () => {
    const d = draft();
    const e = d.ex[0]!;
    addSet(e);
    expect(e.sets).toHaveLength(5);
    expect(e.sets[4]).toMatchObject({ hk: '52.5', hv: '5', kg: '', v: '' });
    tick(d, 0, 0);
    bump(e);
    expect(e.sets.map((s) => s.kg)).toEqual(['52.5', '55', '55', '55', '55']);
    expect(removeSet(e)).toBe(true);
    expect(counts(d)).toEqual([1, 4 + 3 + 2 + 2]);
    const one = d.ex[2]!;
    removeSet(one);
    expect(removeSet(one)).toBe(false);
    cycleUnit(one);
    expect(one.unit).toBe('sec');
    cycleUnit(one);
    cycleUnit(one);
    expect(one.unit).toBe('reps');
  });

  it('writes weights with a decimal comma in French, and saves numbers', () => {
    try {
      setLang('fr');
      const d = draft();
      const e = d.ex[0]!;
      expect(e.sets[0]).toMatchObject({ hk: '52,5', kg: '' });
      tick(d, 0, 0);
      expect(e.sets[0]!.kg).toBe('52,5');
      bump(e);
      expect(e.sets.map((s) => s.kg)).toEqual(['52,5', '55', '55', '55']);
      e.sets[1]!.kg = '57,5';
      const s = gymSession(d, true, null, new Date(Date.UTC(2026, 11, 16, 10)));
      expect(s!.ex![0]!.sets.map((x) => x.kg)).toEqual([52.5, 57.5, 55, 55]);
    } finally {
      setLang('en');
    }
  });

  it('opens a saved gym session with every set ticked', () => {
    const c = ctx();
    const s = c.S.find((x) => x.id === 'sfixcal00001')!;
    const d = draftFrom(c, s) as GymDraft;
    expect(d.editing).toBe(true);
    expect(d.kind).toBe('cal');
    expect(d.ex[1]!.sets.map((x) => [x.kg, x.v, x.done])).toEqual([
      ['5', '6', true],
      ['', '8', true],
      ['', '8', true],
    ]);
    expect(d.ex[1]!.target).toBe('3 × 6–8');
  });
});

describe('runs', () => {
  it('prefills interval reps and distance, test distances and the last distance', () => {
    const c = ctx();
    const iv = buildRun({ ...c, S: [] }, 'Intervals');
    expect([iv.reps, iv.rm, iv.km]).toEqual(['6', '800', '']);
    expect(buildRun(c, '5 km test').km).toBe('5');
    expect(buildRun(c, 'Easy').km).toBe('6.5');
    expect(buildRun(c, 'Tempo').km).toBe('');
  });

  it('opens a saved interval run with per-rep fields', () => {
    const c = ctx();
    const d = draftFrom(c, {
      v: 1,
      id: 'r1',
      kind: 'run',
      tpl: 'Run',
      date: '2026-12-14',
      min: 45,
      rpe: 6,
      notes: 'Steady reps',
      run: { type: 'Intervals', reps: 5, km: 1, sec: 236 },
      savedAt: '',
    }) as RunDraft;
    expect([d.type, d.reps, d.rm, d.km, d.mm, d.ss, d.min]).toEqual(['Intervals', '5', '1000', '', '3', '56', '45']);
  });

  it('defaults the duration to the whole session for paced runs, else the run time', () => {
    const c = fixtureCoach();
    const d = buildRun({ coach: c, S: [] }, 'Easy');
    Object.assign(d, { km: '6.5', mm: '39', ss: '0' });
    expect(runMinDefault(c, d)).toBe(45);
    Object.assign(d, { type: '5 km test', km: '5', mm: '23', ss: '10' });
    expect(runMinDefault(c, d)).toBe(24);
    Object.assign(d, { type: 'Other', mm: '', ss: '' });
    expect(runMinDefault(c, d)).toBe(40);
  });

  it('gives pace feedback against the target range or the test goal', () => {
    const c = fixtureCoach();
    const d = buildRun({ coach: c, S: [] }, 'Easy');
    const msg = (o: Partial<RunDraft>) => paceInfo(c, Object.assign(d, o))?.msg;
    expect(paceInfo(c, Object.assign(d, { km: '', mm: '', ss: '' }))).toBeNull();
    expect(msg({ km: '6.5', mm: '39', ss: '0' })).toBe('Right in the easy zone');
    expect(msg({ km: '6.5', mm: '33', ss: '0' })).toBe('Faster than easy pace: keep easy days slow');
    expect(msg({ type: 'Intervals', reps: '5', rm: '1000', mm: '3', ss: '58' })).toBe('On target');
    expect(msg({ mm: '3', ss: '40' })).toBe('Faster than target: make sure every rep can hold it');
    expect(msg({ mm: '4', ss: '20' })).toBe('Slower than target (3:55–4:05 /km)');
    expect(msg({ type: '5 km test', km: '5', mm: '22', ss: '0' })).toBe('Under the 22:30 goal');
    expect(msg({ mm: '23', ss: '10' })).toBe('0:40 slower than the 22:30 goal');
    expect(msg({ type: 'Other', km: '5', mm: '25', ss: '0' })).toBe('');
    expect(paceInfo(c, Object.assign(d, { type: 'Easy', km: '6.5', mm: '39', ss: '0' }))?.p).toBe(360);
  });
});
