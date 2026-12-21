import { beforeAll, describe, expect, it } from 'vitest';
import { setLang } from '../../src/core/i18n';
import { exportText, goalRows, liftRows, weekHistory } from '../../src/core/progress';
import { fixtureCoach, fixtureSessions } from '../support/fixtures';

// These tests check the English wording; i18n.test.ts checks French, the default.
beforeAll(() => {
  setLang('en');
});

describe('progress', () => {
  const c = fixtureCoach(),
    S = fixtureSessions();

  it('shows each goal type from coach.goals', () => {
    const rows = goalRows(c, S).map((r) => ({ ...r, p: r.p === null ? null : Math.round(r.p * 1000) / 1000 }));
    expect(rows).toEqual([
      { l: '5 km test', g: 'goal 22:30', v: '23:10', p: 0.971, c: '0:40 to go · Sun 13 Dec' },
      {
        l: 'Bench press e1RM',
        g: 'goal 80 kg',
        v: '58.3 kg',
        p: 0.729,
        c: '21.7 kg to go · from 50×5 on Mon 7 Dec',
      },
      { l: 'Muscle-up', g: 'goal: first rep', v: 'Not yet', p: 0, c: 'Log a "Muscle-up" exercise once you get one' },
      { l: 'Dips', g: 'best set', v: '8 reps', p: null, c: 'Fri 11 Dec' },
      { l: 'Wall handstand', g: 'goal 60 s', v: '30 s', p: 0.5, c: '30 s to go' },
    ]);
  });

  it('shows empty goals before anything is logged', () => {
    const rows = goalRows(c, []);
    expect(rows.map((r) => r.c)).toEqual([
      'Log your first 5 km test run to see it here',
      'Log bench press sets to see it here',
      'Log a "Muscle-up" exercise once you get one',
      'Log dip sets to see it here',
      'Log your holds to see it here',
    ]);
  });

  it('finds the best estimated max per main lift', () => {
    const rows = liftRows(c, S);
    expect(rows.map((r) => r.name)).toEqual(['Bench press']);
    expect(rows[0]?.b.v).toBeCloseTo(58.333, 3);
  });

  it('counts sessions per week for the last 8 weeks', () => {
    const w = weekHistory(S, '2026-12-16');
    expect(w).toHaveLength(8);
    expect(w[0]).toEqual({ w: '2026-12-14', n: { run: 0, gym: 0, cal: 0, box: 0 } });
    expect(w[1]).toEqual({ w: '2026-12-07', n: { run: 2, gym: 2, cal: 1, box: 1 } });
    expect(w[7]?.w).toBe('2026-10-26');
  });

  it('copies the log as text in the prototype format', () => {
    expect(exportText(c, S, '2026-12-16')).toBe(
      [
        'Training log · exported Wed, 16 Dec 2026 · 6 sessions, newest first',
        'Plan: Mon Gym A + Boxing · Tue Intervals run · Wed Gym B + Boxing · Thu Easy run + Cal push · Fri Boxing · Sat Tempo run · Sun rest',
        'Profile: 31 y · 168 cm · 62.5 kg',
        'Goals: 5 km test under 22:30 · Bench press 80 kg · Muscle-up · Dips · Wall handstand 60 s',
        'Format: kg×reps, "×3" = 3 identical sets, BW = bodyweight, +kg = added weight, RPE = effort 1–10',
        '',
        'Week of 7 Dec 2026: run 2, gym 2, cali 1, boxing 1, other 0',
        '2026-12-13 Sun · Run 5 km test · 35 min · RPE 9 · 5 km in 23:10 · 4:38 /km',
        '2026-12-12 Sat · Boxing · 30 min · RPE 7',
        '  Note: Jab and footwork.',
        '2026-12-11 Fri · Cal push · 40 min · RPE 7',
        '  Wall handstand hold: 25 s, 30 s',
        '  Dip: +5×6, BW×8 ×2',
        '2026-12-10 Thu · Run Easy · 45 min · RPE 4 · 6.5 km in 39:00 · 6:00 /km · HR 142',
        '  Note: Easy loop by the river.',
        '2026-12-09 Wed · Gym B · 50 min · RPE 6',
        '  Leg curl: 25×12 ×2',
        "  Farmer's carry: 24 kg × 30 m ×2",
        '2026-12-07 Mon · Gym A · 55 min · RPE 7',
        '  Bench press: 50×5 ×3',
        '  Seated row: 40×10 ×2, 40×9',
        '  Face pull: 15×15 ×2',
        '  Biceps curl: 12×10 ×2',
        '  Note: Felt strong.',
      ].join('\n'),
    );
  });
});
