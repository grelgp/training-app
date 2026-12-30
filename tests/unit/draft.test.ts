import { beforeAll, describe, expect, it } from 'vitest';
import { setLang } from '../../src/core/i18n';
import {
  addRound,
  addSet,
  blockOf,
  blocks,
  build,
  buildRun,
  counts,
  cycleUnit,
  draftFrom,
  extraNames,
  guessUnit,
  mkEx,
  moveBlock,
  paceInfo,
  removeRound,
  roundDone,
  runMinDefault,
  splitBlock,
  supersets,
  tick,
  tickRound,
  typeValue,
} from '../../src/core/draft';
import type { Ctx, GymDraft, RunDraft } from '../../src/core/draft';
import { normalizeCoach } from '../../src/core/coach';
import { gymSession } from '../../src/core/save';
import { startRest } from '../../src/core/timer';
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

  it('adds and removes sets, and cycles the unit', () => {
    const d = draft();
    const e = d.ex[0]!;
    addRound(d, 0);
    expect(e.sets).toHaveLength(5);
    expect(e.sets[4]).toMatchObject({ hk: '52.5', hv: '5', kg: '', v: '' });
    tick(d, 0, 0);
    expect(removeRound(d, 0)).toBe(true);
    expect(counts(d)).toEqual([1, 4 + 3 + 2 + 2]);
    const one = d.ex[2]!;
    removeRound(d, 2);
    expect(removeRound(d, 2)).toBe(false);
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
      e.sets[1]!.kg = '57,5';
      const s = gymSession(d, true, null, new Date(Date.UTC(2026, 11, 16, 10)));
      expect(s!.ex![0]!.sets.map((x) => x.kg)).toEqual([52.5, 57.5, 52.5, 52.5]);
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

/** Gym D: Squat · Calf raise + Leg raise (2 and 3 sets) · Leg curl. */
export function supersetCtx(): Ctx {
  const raw = JSON.parse(coachText());
  raw.templates['Gym D'] = {
    kind: 'gym',
    sub: '',
    ex: [
      ['Squat', 2, '6', "2'"],
      ['Calf raise', 2, '15', 'superset with leg raises'],
      ['Leg raise', 3, '10', '75"'],
      ['Leg curl', 2, '12', '60"'],
    ],
  };
  return { coach: normalizeCoach(raw), S: [] };
}

describe('supersets', () => {
  const draft = (): GymDraft => build(supersetCtx(), 'Gym D', Date.UTC(2026, 11, 16, 9), '2026-12-16');
  const done = (d: GymDraft) => d.ex.map((e) => e.sets.map((s) => (s.done ? 1 : 0)).join(''));

  it('chains an exercise whose rest says superset with the next one', () => {
    const def = (rest: string): [string, number, string, string] => ['X', 3, '10', rest];
    expect(supersets([def("2'"), def('superset'), def('60"'), def('90"')])).toEqual([undefined, 1, 1, undefined]);
    // Three in a row, then another pair; the last exercise has nothing after it to go with.
    expect(supersets([def('En superset avec X'), def('super-set'), def('60"'), def('superset'), def('superset with X')])).toEqual([1, 1, 1, 2, 2]);
    expect(supersets([def('60"'), def('superset')])).toEqual([undefined, undefined]);
  });

  it('groups the workout into blocks, also when a saved session is opened', () => {
    const d = draft();
    expect(blocks(d)).toEqual([[0], [1, 2], [3]]);
    expect(blockOf(d, 2)).toEqual([1, 2]);
    const s = gymSession(d, true, null, new Date(0))!;
    expect(blocks(draftFrom(supersetCtx(), s) as GymDraft)).toEqual([[0], [1, 2], [3]]);
    // Without its partner, an exercise is on its own.
    d.ex.splice(2, 1);
    expect(blocks(d)).toEqual([[0], [1], [2]]);
  });

  it('ticks and unticks a whole round, also when one exercise has fewer sets', () => {
    const d = draft();
    expect(tickRound(d, 1, 0, 1000)).toBe(-1);
    expect(done(d)).toEqual(['00', '10', '100', '00']);
    expect(d.ex[2]!.sets[0]).toMatchObject({ v: '10', done: true });
    expect(d.lastTick).toBe(1000);
    expect(tickRound(d, 1, 2)).toBe(-1);
    expect(done(d)).toEqual(['00', '10', '101', '00']);
    expect(tickRound(d, 2, 0)).toBe(-1);
    expect(done(d)).toEqual(['00', '00', '001', '00']);
    // A round half done (ticked while split) is completed, not unticked.
    tick(d, 1, 1);
    expect(roundDone(d, 1, 1)).toBe(false);
    tickRound(d, 1, 1);
    expect(done(d)).toEqual(['00', '01', '011', '00']);
  });

  it('ticks nothing when a set of the round has no count, and says which', () => {
    const d = draft();
    d.ex[2]!.sets[0]!.hv = '';
    expect(tickRound(d, 1, 0, 1000)).toBe(2);
    expect(done(d)).toEqual(['00', '00', '000', '00']);
    expect(d.lastTick).toBe(0);
  });

  it('adds and removes rounds: shorter exercises catch up first', () => {
    const d = draft();
    const n = () => d.ex.map((e) => e.sets.length);
    addRound(d, 1);
    expect(n()).toEqual([2, 3, 3, 2]);
    addRound(d, 2);
    expect(n()).toEqual([2, 4, 4, 2]);
    for (let k = 0; k < 3; k++) expect(removeRound(d, 1)).toBe(true);
    expect(n()).toEqual([2, 1, 1, 2]);
    expect(removeRound(d, 1)).toBe(false);
  });

  it('splits and puts back together, keeping the ticks', () => {
    const d = draft();
    tickRound(d, 1, 0);
    splitBlock(d, 2, true);
    expect(blocks(d)).toEqual([[0], [1], [2], [3]]);
    expect(done(d)).toEqual(['00', '10', '100', '00']);
    splitBlock(d, 1, false);
    expect(blocks(d)).toEqual([[0], [1, 2], [3]]);
  });
});

describe('reordering', () => {
  const draft = (): GymDraft => build(supersetCtx(), 'Gym D', Date.UTC(2026, 11, 16, 9), '2026-12-16');
  const names = (d: GymDraft) => blocks(d).map((b) => b.map((k) => d.ex[k]!.name).join(' + '));

  it('moves an exercise up or down, and a superset whole', () => {
    const d = draft();
    moveBlock(d, 2, 0);
    expect(names(d)).toEqual(['Leg curl', 'Squat', 'Calf raise + Leg raise']);
    moveBlock(d, 2, 1);
    expect(names(d)).toEqual(['Leg curl', 'Calf raise + Leg raise', 'Squat']);
    moveBlock(d, 0, 2);
    expect(names(d)).toEqual(['Calf raise + Leg raise', 'Squat', 'Leg curl']);
    moveBlock(d, 1, 1);
    expect(names(d)).toEqual(['Calf raise + Leg raise', 'Squat', 'Leg curl']);
  });

  it('saves the sets in the new order, with what was typed', () => {
    const d = draft();
    d.ex[3]!.sets[0]!.kg = '30';
    tick(d, 3, 0);
    tick(d, 0, 0);
    moveBlock(d, 2, 0);
    expect(gymSession(d, false)!.ex).toEqual([
      { name: 'Leg curl', unit: 'reps', sets: [{ kg: 30, reps: 12 }] },
      { name: 'Squat', unit: 'reps', sets: [{ reps: 6 }] },
    ]);
  });

  it('keeps the running rest on its exercise, also when another has the same name', () => {
    const d = draft();
    d.ex.push({ ...d.ex[0]!, sets: d.ex[0]!.sets.map((s) => ({ ...s })) });
    const own = d.ex[4]!;
    tick(d, 4, 0, false, 1000);
    startRest(d, 4, 0, 1000);
    moveBlock(d, 3, 1);
    expect(d.ex[d.rest!.i]).toBe(own);
    expect(d.rest!.i).toBe(1);
  });

  it('a split superset goes back together only while its exercises are neighbours', () => {
    const d = draft();
    splitBlock(d, 1, true);
    moveBlock(d, 0, 1);
    expect(blockOf(d, 0, true)).toEqual([0]);
    moveBlock(d, 1, 2);
    expect(blockOf(d, 0, true)).toEqual([0, 1]);
    moveBlock(d, 1, 0);
    splitBlock(d, 0, false);
    expect(names(d)).toEqual(['Leg raise + Calf raise', 'Squat', 'Leg curl']);
  });
});

describe('effort and note of an exercise', () => {
  const at = new Date(Date.UTC(2026, 11, 16, 10));

  it('are saved with the exercise, only when given, and come back when it is edited', () => {
    const d = build(ctx(), 'Gym A', Date.UTC(2026, 11, 16, 9), '2026-12-16');
    d.ex.forEach((e, i) => e.sets.forEach((_s, j) => tick(d, i, j, true)));
    Object.assign(d.ex[0]!, { rpe: 8.5, notes: ' Last set slow ' });
    Object.assign(d.ex[1]!, { rpe: null, notes: '  ', rate: true });
    const s = gymSession(d, false, null, at)!;
    expect(s.ex![0]).toEqual({ name: 'Bench press', unit: 'reps', sets: Array(4).fill({ kg: 52.5, reps: 5 }), rpe: 8.5, notes: 'Last set slow' });
    expect(Object.keys(s.ex![1]!)).toEqual(['name', 'unit', 'sets']);
    const e = (draftFrom(ctx(), s) as GymDraft).ex;
    expect([e[0]!.rpe, e[0]!.notes, e[1]!.rpe, e[1]!.notes]).toEqual([8.5, 'Last set slow', null, '']);
  });

  it('show in the exercise\'s "last time" of the next workout', () => {
    const c = ctx();
    const last = c.S.find((s) => s.tpl === 'Gym A')!;
    Object.assign(last.ex!.find((e) => e.name === 'Bench press')!, { rpe: 8.5, notes: 'Last set\nslow' });
    expect(mkEx(c, 'Bench press', def(c, 'Gym A', 'Bench press'), 'Gym A').last).toBe('Mon 7 Dec: 50×5 ×3 · effort 8.5 · “Last set slow”');
  });

  it('keep the note of an exercise with no set done, in the session\'s notes', () => {
    const d = build(ctx(), 'Gym A', Date.UTC(2026, 11, 16, 9), '2026-12-16');
    tick(d, 0, 0);
    d.notes = 'Short on time';
    d.ex[1]!.notes = 'Machine taken';
    const s = gymSession(d, false, null, at)!;
    expect(s.ex!.map((e) => e.name)).toEqual(['Bench press']);
    expect(s.notes).toBe('Short on time\nSeated row: Machine taken');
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
