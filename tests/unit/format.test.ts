import { beforeAll, describe, expect, it } from 'vitest';
import { setLang } from '../../src/core/i18n';
import {
  e1rm,
  fmtMin,
  fmtSet,
  lab,
  mmss,
  restTxt,
  runLine,
  setsLine,
  summary,
  title,
  topSet,
} from '../../src/core/format';
import { addDays, dow, fmtD, monday } from '../../src/core/dates';
import { kgS, lcFirst, newId, num } from '../../src/core/util';
import type { Session } from '../../src/core/types';

// These tests check the English wording; i18n.test.ts checks French, the default.
beforeAll(() => {
  setLang('en');
});

describe('time and pace formatting', () => {
  it('formats seconds as m:ss, and h:mm:ss from one hour', () => {
    expect(mmss(0)).toBe('0:00');
    expect(mmss(59)).toBe('0:59');
    expect(mmss(61)).toBe('1:01');
    expect(mmss(1200)).toBe('20:00');
    expect(mmss(3600)).toBe('1:00:00');
    expect(mmss(3725)).toBe('1:02:05');
    expect(mmss(182.6)).toBe('3:03');
  });

  it('formats pace per km for whole runs and interval reps', () => {
    expect(mmss(183 / 0.8)).toBe('3:49');
    expect(runLine({ type: 'Intervals', reps: 5, km: 1, sec: 236 })).toBe('5 × 1000 m, avg 3:56 · 3:56 /km');
    expect(runLine({ type: 'Easy', km: 6.5, sec: 2340, hr: 142 })).toBe('6.5 km in 39:00 · 6:00 /km · HR 142');
    expect(runLine({ type: 'Trail', km: 0, sec: 600 })).toBe('0 km in 10:00');
    expect(runLine(undefined)).toBe('');
  });

  it('formats durations and rest times', () => {
    expect(fmtMin(45)).toBe('45 min');
    expect(fmtMin(60)).toBe('1 h 00');
    expect(fmtMin(67)).toBe('1 h 07');
    expect(fmtMin(135)).toBe('2 h 15');
    expect(restTxt("2'")).toBe("rest 2'");
    expect(restTxt('superset with curls')).toBe('superset with curls');
  });
});

describe('estimated max (Epley)', () => {
  it('uses kg × (1 + reps/30) for sets of 12 reps or fewer', () => {
    expect(e1rm(60, 5)).toBeCloseTo(70, 9);
    expect(e1rm(60, 7)).toBeCloseTo(74, 9);
    expect(e1rm(50, 12)).toBeCloseTo(70, 9);
    expect(e1rm(100, 1)).toBeCloseTo(103.333, 3);
  });

  it('ignores sets above 12 reps, bodyweight sets and empty sets', () => {
    expect(e1rm(50, 13)).toBe(0);
    expect(e1rm(0, 5)).toBe(0);
    expect(e1rm(60, 0)).toBe(0);
  });
});

describe('set lines', () => {
  it('formats one set per unit and kind', () => {
    expect(fmtSet({ kg: 60, reps: 5 }, 'reps', 'gym')).toBe('60×5');
    expect(fmtSet({ reps: 8 }, 'reps', 'gym')).toBe('BW×8');
    expect(fmtSet({ kg: 5, reps: 6 }, 'reps', 'cal')).toBe('+5×6');
    expect(fmtSet({ kg: 5, sec: 30 }, 'sec', 'cal')).toBe('+5 kg 30 s');
    expect(fmtSet({ sec: 30 }, 'sec', 'cal')).toBe('30 s');
    expect(fmtSet({ kg: 24, m: 30 }, 'm', 'gym')).toBe('24 kg × 30 m');
    expect(fmtSet({ kg: 15.75, reps: 12 }, 'reps', 'gym')).toBe('15.8×12');
  });

  it('groups identical neighbouring sets and finds the top set', () => {
    const e = {
      name: 'Bench press',
      unit: 'reps' as const,
      sets: [
        { kg: 50, reps: 5 },
        { kg: 60, reps: 5 },
        { kg: 60, reps: 5 },
        { kg: 60, reps: 7 },
      ],
    };
    expect(setsLine(e, 'gym')).toBe('50×5, 60×5 ×2, 60×7');
    expect(topSet(e, 'gym')).toBe('60×7');
  });

  it('summarises a session and titles it', () => {
    const s: Session = {
      v: 1,
      id: 'x',
      kind: 'gym',
      tpl: 'Free',
      date: '2026-12-16',
      min: 40,
      rpe: null,
      notes: '',
      savedAt: '',
      ex: ['A', 'B', 'C', 'D'].map((name) => ({ name, unit: 'reps' as const, sets: [{ kg: 10, reps: 10 }] })),
    };
    expect(summary(s)).toBe('A 10×10 · B 10×10 · C 10×10 · +1 more');
    expect(title(s)).toBe('Free workout');
    expect(title({ ...s, kind: 'box', tpl: 'Boxing', ex: undefined })).toBe('Boxing');
    expect(summary({ ...s, kind: 'oth', tpl: 'Padel', ex: undefined, notes: 'Doubles' })).toBe('40 min · Doubles');
    expect(lab('Gym A')).toBe('Gym A');
  });
});

describe('small helpers', () => {
  it('reads numbers typed with a comma or a dot', () => {
    expect(num('2,5')).toBe(2.5);
    expect(num('60')).toBe(60);
    expect(num('')).toBeNaN();
    expect(num('abc')).toBeNaN();
    expect(kgS(15.75)).toBe('15.8');
  });

  it('makes ids in the same format as the existing files', () => {
    const now = Date.UTC(2026, 11, 16, 12);
    const id = newId(now);
    expect(id).toMatch(/^s[0-9a-z]+$/);
    expect(id.slice(1, -4)).toBe(now.toString(36));
    expect(id).toHaveLength(1 + now.toString(36).length + 4);
  });

  it('lower-cases a leading capital but not acronyms', () => {
    expect(lcFirst('Bench press')).toBe('bench press');
    expect(lcFirst('Wall HSPU')).toBe('wall HSPU');
    expect(lcFirst('HSPU negative')).toBe('HSPU negative');
  });

  it('finds the Monday of a week across month and year ends', () => {
    expect(monday('2026-12-16')).toBe('2026-12-14');
    expect(monday('2026-12-14')).toBe('2026-12-14');
    expect(monday('2026-12-20')).toBe('2026-12-14');
    expect(monday('2027-01-01')).toBe('2026-12-28');
    expect(dow('2026-12-20')).toBe(6);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(fmtD('2026-12-07')).toBe('Mon 7 Dec');
  });
});
