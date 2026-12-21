import { beforeAll, describe, expect, it } from 'vitest';
import { setLang } from '../../src/core/i18n';
import { EMPTY_COACH, normalizeCoach, okP, parseCoach, pkind, planFor, profileText } from '../../src/core/coach';
import { coachText, fixtureCoach } from '../support/fixtures';

// These tests check the English wording; i18n.test.ts checks French, the default.
beforeAll(() => {
  setLang('en');
});

const names = (items: { t: string; r?: string }[]) => items.map((p) => p.r || p.t);

describe('plan lookup', () => {
  const c = fixtureCoach();

  it("uses the week's entry in coach.plan when there is one", () => {
    expect(names(planFor(c, '2026-12-16'))).toEqual(['Gym B', 'Boxing', 'Easy']);
    expect(names(planFor(c, '2026-12-14'))).toEqual(['Easy']);
  });

  it('treats an empty day in a plan week as a rest day, without falling back', () => {
    expect(planFor(c, '2026-12-19')).toEqual([]);
  });

  it('drops unknown templates and run types', () => {
    expect(names(planFor(c, '2026-12-18'))).toEqual(['Boxing']);
  });

  it('falls back to planDefault for other weeks', () => {
    expect(names(planFor(c, '2026-12-21'))).toEqual(['Gym A', 'Boxing']);
    expect(names(planFor(c, '2026-12-23'))).toEqual(['Gym B', 'Boxing']);
    expect(planFor(c, '2026-12-27')).toEqual([]);
  });

  it('falls back to planDefault for a day a short plan week leaves out', () => {
    const short = normalizeCoach({ ...JSON.parse(coachText()), plan: { '2026-12-21': [[{ t: 'Gym B' }]] } });
    expect(names(planFor(short, '2026-12-21'))).toEqual(['Gym B']);
    expect(names(planFor(short, '2026-12-22'))).toEqual(['Intervals']);
  });

  it('has no plan before coach.json has been loaded', () => {
    expect(planFor(EMPTY_COACH, '2026-12-16')).toEqual([]);
  });

  it('knows the kind of each plan item', () => {
    expect(pkind(c, { t: 'Run', r: 'Easy' })).toBe('run');
    expect(pkind(c, { t: 'Boxing' })).toBe('box');
    expect(pkind(c, { t: 'Cal push' })).toBe('cal');
    expect(okP(c, { t: 'Run' })).toBe(false);
  });
});

describe('reading coach.json', () => {
  it('reads every section of the file', () => {
    const c = fixtureCoach();
    expect(c.msg).toMatch(/^Test week/);
    expect(c.targets).toEqual({ run: 2, gym: 2, cal: 1, box: 3 });
    expect(Object.keys(c.templates)).toEqual(['Gym A', 'Gym B', 'Cal push', 'Free']);
    expect(c.templates['Gym B']?.ex[2]).toEqual(["Farmer's carry", 2, '30', '60"', 'm']);
    expect(c.templates['Gym A']?.ex[0]).toEqual(['Bench press', 3, '5', "2'"]);
    expect(c.runTypes.Easy).toEqual({ plan: '40 min at 5:30–6:00 /km.', lo: 330, hi: 360, min: 45, easy: true });
    expect(c.goals.map((g) => g.type)).toEqual(['runBest', 'e1rm', 'maxReps', 'maxReps', 'maxSec']);
    expect(c.next['Gym A|Bench press']).toEqual({ sets: 4, kg: 52.5, reps: 5, note: 'Add 2.5 kg, keep 5 reps.' });
    expect(c.profile).toEqual({ age: 31, heightCm: 168, weightKg: 62.5 });
    expect(profileText(c.profile)).toBe('31 y · 168 cm · 62.5 kg');
  });

  it('keeps only the profile fields that are positive numbers', () => {
    const c = normalizeCoach({ profile: { age: '40', heightCm: 0, weightKg: 'heavy', shoe: 42 } });
    expect(c.profile).toEqual({ age: 40 });
    expect(profileText(c.profile)).toBe('40 y');
    expect(profileText(normalizeCoach({}).profile)).toBe('');
  });

  it('rejects files that are not one JSON object', () => {
    expect(parseCoach('{ "msg": "hi", }').ok).toBe(false);
    expect(parseCoach('[1, 2]').ok).toBe(false);
    expect(parseCoach('').ok).toBe(false);
    expect(parseCoach(coachText()).ok).toBe(true);
  });

  it('skips bad entries instead of failing', () => {
    const c = normalizeCoach({
      targets: { run: '3', gym: 'x' },
      planDefault: [[{ t: 'Gym A' }, 'junk', { r: 'Easy' }]],
      templates: {
        'Gym A': { kind: 'gym', sub: 'Upper', ex: [['Bench press', 4, 5, "2'"], [42], 'junk', ['Row', 'x', '8', '', 'feet']] },
        Broken: 'nope',
      },
      runTypes: { Easy: { plan: 'Slow', lo: '315', easy: true } },
      goals: [{ type: 'e1rm', exercise: 'Bench press' }, { type: 'nope', exercise: 'X' }, { type: 'runBest' }],
      next: { 'Gym A|Bench press': { kg: '60', reps: 5, note: '  ' } },
    });
    expect(c.targets).toEqual({ run: 3, gym: 0, cal: 0, box: 0 });
    expect(c.planDefault[0]).toEqual([{ t: 'Gym A' }]);
    expect(c.planDefault).toHaveLength(7);
    expect(c.templates['Gym A']?.ex).toEqual([
      ['Bench press', 4, '5', "2'"],
      ['Row', 3, '8', ''],
    ]);
    expect(c.templates.Broken).toBeUndefined();
    expect(c.templates.Free?.ex).toEqual([]);
    expect(c.runTypes.Easy).toEqual({ plan: 'Slow', lo: 315, easy: true });
    expect(c.goals).toEqual([{ label: 'Bench press', type: 'e1rm', exercise: 'Bench press' }]);
    expect(c.next['Gym A|Bench press']).toEqual({ kg: 60, reps: 5 });
  });

  it('offers generic run types and a free workout before the first sync', () => {
    expect(Object.keys(EMPTY_COACH.runTypes)).toContain('Intervals');
    expect(EMPTY_COACH.templates.Free).toBeDefined();
    expect(EMPTY_COACH.msg).toBe('');
  });
});
