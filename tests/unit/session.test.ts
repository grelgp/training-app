import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  commitMessage,
  idFromPath,
  normalizeSession,
  serializeSession,
  sessionPath,
} from '../../src/core/session';
import { boxingSession, gymSession, quickSession, runSession } from '../../src/core/save';
import { setLang } from '../../src/core/i18n';
import { draftFrom } from '../../src/core/draft';
import type { DEx, GymDraft, RunDraft } from '../../src/core/draft';
import type { Session } from '../../src/core/types';
import { REAL_DATA, fixtureCoach, importedPath, importedRun, repoFiles } from '../support/fixtures';

const roundTrip = (path: string, text: string) =>
  serializeSession(normalizeSession(JSON.parse(text), idFromPath(path)) as Session);

describe('session serialization', () => {
  it('writes the exact file layout, whatever the key order in memory', () => {
    const s = {
      savedAt: '2026-12-16T18:00:00.000Z',
      ex: [{ sets: [{ reps: 5, kg: 60 }, { reps: 8 }], unit: 'reps', name: 'Bench press' }],
      notes: 'Felt "easy"',
      rpe: 7,
      min: 55,
      date: '2026-12-16',
      tpl: 'Gym A',
      kind: 'gym',
      id: 'sabc',
      v: 1,
    } as unknown as Session;
    expect(serializeSession(s)).toBe(
      [
        '{',
        '  "v": 1,',
        '  "id": "sabc",',
        '  "kind": "gym",',
        '  "tpl": "Gym A",',
        '  "date": "2026-12-16",',
        '  "min": 55,',
        '  "rpe": 7,',
        '  "notes": "Felt \\"easy\\"",',
        '  "ex": [',
        '    { "name": "Bench press", "unit": "reps", "sets": [{ "kg": 60, "reps": 5 }, { "reps": 8 }] }',
        '  ],',
        '  "savedAt": "2026-12-16T18:00:00.000Z"',
        '}',
        '',
      ].join('\n'),
    );
  });

  it('writes and reads an exercise\'s own effort and note after its sets', () => {
    const line = '    { "name": "Leg raise", "unit": "reps", "sets": [{ "reps": 10 }], "rpe": 8.5, "notes": "Swinging \\"a bit\\"" }';
    const text = `{\n  "v": 1,\n  "id": "sabc",\n  "kind": "gym",\n  "tpl": "Gym A",\n  "date": "2026-12-16",\n  "min": 55,\n  "rpe": 7,\n  "notes": "",\n  "ex": [\n${line}\n  ],\n  "savedAt": "2026-12-16T18:00:00.000Z"\n}\n`;
    expect(roundTrip('sessions/2026/2026-12-16_sabc.json', text)).toBe(text);
    // Values that aren't an effort or a note are left out.
    const s = normalizeSession({ kind: 'gym', date: '2026-12-16', id: 'x', ex: [{ name: 'A', sets: [], rpe: 'hard', notes: ' ' }] })!;
    expect(s.ex).toEqual([{ name: 'A', unit: 'reps', sets: [] }]);
  });

  it('writes a run on one line, intervals with reps before km', () => {
    const s: Session = {
      v: 1,
      id: 'srun1',
      kind: 'run',
      tpl: 'Run',
      date: '2026-12-02',
      min: 50,
      rpe: 7,
      notes: 'Steady reps',
      run: { type: 'Intervals', km: 1, sec: 236, reps: 5 },
      savedAt: '2026-12-02T18:02:11.508Z',
    };
    expect(serializeSession(s)).toBe(
      [
        '{',
        '  "v": 1,',
        '  "id": "srun1",',
        '  "kind": "run",',
        '  "tpl": "Run",',
        '  "date": "2026-12-02",',
        '  "min": 50,',
        '  "rpe": 7,',
        '  "notes": "Steady reps",',
        '  "run": { "type": "Intervals", "reps": 5, "km": 1, "sec": 236 },',
        '  "savedAt": "2026-12-02T18:02:11.508Z"',
        '}',
        '',
      ].join('\n'),
    );
  });

  it('writes nulls, accents and unknown fields (kept before savedAt)', () => {
    const s = {
      ...boxingSession('sbox1', '2026-12-16', new Date('2026-12-16T09:00:00.000Z')),
      notes: 'Crochets — très bien',
      source: 'watch',
    } as Session;
    expect(serializeSession(s)).toBe(
      [
        '{',
        '  "v": 1,',
        '  "id": "sbox1",',
        '  "kind": "box",',
        '  "tpl": "Boxing",',
        '  "date": "2026-12-16",',
        '  "min": 20,',
        '  "rpe": null,',
        '  "notes": "Crochets — très bien",',
        '  "source": "watch",',
        '  "savedAt": "2026-12-16T09:00:00.000Z"',
        '}',
        '',
      ].join('\n'),
    );
  });

  it('round-trips every fixture file byte for byte', () => {
    const files = repoFiles().filter((f) => f.path.startsWith('sessions/'));
    expect(files.length).toBeGreaterThan(4);
    for (const f of files) expect(roundTrip(f.path, f.text), f.path).toBe(f.text);
  });

  it.skipIf(!existsSync(join(REAL_DATA, 'sessions')))('round-trips the real session files byte for byte (local only)', () => {
    const files = repoFiles(REAL_DATA).filter((f) => f.path.startsWith('sessions/'));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(roundTrip(f.path, f.text), f.path).toBe(f.text);
  });
});

describe('paths and commit messages', () => {
  it('names files sessions/YYYY/YYYY-MM-DD_<id>.json', () => {
    expect(sessionPath({ date: '2026-12-16', id: 'sabc' })).toBe('sessions/2026/2026-12-16_sabc.json');
    expect(idFromPath('sessions/2026/2026-12-15_smy0k2a9qz7w.json')).toBe('smy0k2a9qz7w');
    expect(idFromPath('coach.json')).toBeUndefined();
  });

  it('writes short commit messages', () => {
    const base = { v: 1, id: 'x', date: '2026-12-16', min: null, rpe: null, notes: '', savedAt: '' };
    expect(commitMessage('Log', { ...base, kind: 'gym', tpl: 'Gym A' })).toBe('Log Gym A 2026-12-16');
    expect(commitMessage('Log', { ...base, kind: 'gym', tpl: 'Free' })).toBe('Log Free workout 2026-12-16');
    expect(commitMessage('Update', { ...base, kind: 'run', tpl: 'Run', run: { type: 'Easy', km: 5, sec: 1800 } })).toBe(
      'Update Easy run 2026-12-16',
    );
    expect(commitMessage('Delete', { ...base, kind: 'box', tpl: 'Boxing' })).toBe('Delete Boxing 2026-12-16');
    expect(commitMessage('Log', { ...base, kind: 'oth', tpl: 'Padel' })).toBe('Log Padel 2026-12-16');
  });
});

describe('reading session files', () => {
  it('rejects files without a valid kind, date or id', () => {
    expect(normalizeSession(null)).toBeNull();
    expect(normalizeSession({ kind: 'gym', id: 'a' })).toBeNull();
    expect(normalizeSession({ kind: 'yoga', date: '2026-12-16', id: 'a' })).toBeNull();
    expect(normalizeSession({ kind: 'box', date: '2026-12-16' })).toBeNull();
  });

  it('tolerates hand edits: number strings, missing fields, bad entries', () => {
    const s = normalizeSession(
      {
        kind: 'gym',
        date: '2026-12-16',
        min: '45',
        rpe: '7',
        ex: [{ name: 'Row', unit: 'feet', sets: [{ kg: '40', reps: 8 }, 'junk'] }, { sets: [] }],
        coachNote: 'kept',
      },
      'sfile',
    ) as Session;
    expect(s).toMatchObject({ v: 1, id: 'sfile', tpl: 'Free', min: 45, rpe: 7, notes: '', savedAt: '', coachNote: 'kept' });
    expect(s.ex).toEqual([{ name: 'Row', unit: 'reps', sets: [{ kg: 40, reps: 8 }] }]);
    const r = normalizeSession({ kind: 'run', date: '2026-12-16', id: 'r', run: { type: 'Easy', km: '5', sec: 1800 } });
    expect(r?.run).toEqual({ type: 'Easy', km: 5, sec: 1800 });
  });
});

const dset = (kg: string, v: string, done: boolean, hk = '', hv = '') => ({ kg, v, hk, hv, done });
const dex = (name: string, sets: DEx['sets'], unit: DEx['unit'] = 'reps'): DEx => ({
  name,
  unit,
  target: '',
  rest: '',
  last: '',
  tip: '',
  sets,
});

function gymDraft(over: Partial<GymDraft> = {}): GymDraft {
  return {
    id: 'sg1',
    kind: 'gym',
    tpl: 'Gym A',
    date: '2026-12-16',
    min: '67',
    rpe: 6,
    notes: '  Good session ',
    editing: false,
    start: 0,
    lastTick: 0,
    ex: [
      dex('Bench press', [dset('60', '5', true), dset('', '', false, '60', '5'), dset('15,75', '12', true)]),
      dex('Dip', [dset('', '', false, '', '8')]),
      dex('Plank', [dset('', '45', true)], 'sec'),
    ],
    ...over,
  };
}

describe('saving drafts as sessions', () => {
  const now = new Date('2026-12-16T18:00:00.000Z');

  it('saves only ticked sets, rounds kg to 0.1 and leaves kg out for bodyweight', () => {
    const s = gymSession(gymDraft(), false, null, now) as Session;
    expect(s).toEqual({
      v: 1,
      id: 'sg1',
      kind: 'gym',
      tpl: 'Gym A',
      date: '2026-12-16',
      min: 67,
      rpe: 6,
      notes: 'Good session',
      ex: [
        { name: 'Bench press', unit: 'reps', sets: [{ kg: 60, reps: 5 }, { kg: 15.8, reps: 12 }] },
        { name: 'Plank', unit: 'sec', sets: [{ sec: 45 }] },
      ],
      savedAt: '2026-12-16T18:00:00.000Z',
    });
  });

  it('can save every filled set as done, from typed values or hints', () => {
    const s = gymSession(gymDraft(), true, null, now) as Session;
    expect(s.ex?.map((e) => e.sets)).toEqual([
      [
        { kg: 60, reps: 5 },
        { kg: 60, reps: 5 },
        { kg: 15.8, reps: 12 },
      ],
      [{ reps: 8 }],
      [{ sec: 45 }],
    ]);
  });

  it('returns nothing when no set is ticked, and keeps unknown fields when editing', () => {
    const none = gymDraft({ ex: [dex('Row', [dset('40', '8', false)])] });
    expect(gymSession(none, false, null, now)).toBeNull();
    const orig = { source: 'claude' } as unknown as Session;
    expect(gymSession(gymDraft({ min: '' }), false, orig, now)).toMatchObject({ min: null, source: 'claude' });
  });

  const runDraft = (over: Partial<RunDraft>): RunDraft => ({
    id: 'sr1',
    kind: 'run',
    tpl: 'Run',
    type: 'Easy',
    date: '2026-12-16',
    min: '',
    rpe: null,
    notes: '',
    hr: '',
    km: '',
    reps: '',
    rm: '',
    mm: '',
    ss: '',
    editing: false,
    start: 0,
    lastTick: 0,
    ...over,
  });

  it('saves intervals as one rep: km per rep, average rep time, rep count', () => {
    const s = runSession(fixtureCoach(), runDraft({ type: 'Intervals', reps: '5', rm: '1000', mm: '3', ss: '56' }), null, now);
    expect(s).toMatchObject({ min: 50, run: { type: 'Intervals', reps: 5, km: 1, sec: 236 } });
  });

  it('saves other runs as the whole effort, km to 0.01, optional heart rate', () => {
    const s = runSession(fixtureCoach(), runDraft({ km: '6,234', mm: '38', ss: '5', hr: '148', min: '50' }), null, now);
    expect(s).toMatchObject({ min: 50, run: { type: 'Easy', km: 6.23, sec: 2285, hr: 148 } });
    const t = runSession(fixtureCoach(), runDraft({ type: '5 km test', km: '5', mm: '23', ss: '10' }), null, now);
    expect(t).toMatchObject({ min: 24, run: { type: '5 km test', km: 5, sec: 1390 } });
    expect((t as Session).run).not.toHaveProperty('hr');
  });

  it('says what is missing, in the app\'s language', () => {
    const intervals = () => runSession(fixtureCoach(), runDraft({ type: 'Intervals', reps: '6', rm: '800' }));
    const easy = () => runSession(fixtureCoach(), runDraft({ km: '5' }));
    expect(intervals()).toBe('Ajoute les répétitions, la distance et le temps par rép.');
    expect(easy()).toBe('Ajoute la distance et le temps.');
    setLang('en');
    try {
      expect(intervals()).toBe('Add reps, rep distance and time per rep.');
      expect(easy()).toBe('Add distance and time.');
    } finally {
      setLang('fr');
    }
  });

  it('saves boxing and other sports', () => {
    const q = quickSession(
      { id: 'sq1', kind: 'oth', tpl: 'Padel', date: '2026-12-16', min: '90', rpe: 7, notes: ' Doubles ' },
      now,
    );
    expect(q).toEqual({
      v: 1,
      id: 'sq1',
      kind: 'oth',
      tpl: 'Padel',
      date: '2026-12-16',
      min: 90,
      rpe: 7,
      notes: 'Doubles',
      savedAt: '2026-12-16T18:00:00.000Z',
    });
    expect(boxingSession('sb', '2026-12-16', now)).toEqual({
      v: 1,
      id: 'sb',
      kind: 'box',
      tpl: 'Boxing',
      date: '2026-12-16',
      min: 20,
      rpe: null,
      notes: '',
      savedAt: '2026-12-16T18:00:00.000Z',
    });
  });
});

describe('runs imported from the watch', () => {
  it('keep their layout, and adding the effort in the app changes only rpe and savedAt', () => {
    const path = importedPath('2026-12-16'),
      text = importedRun('2026-12-16'),
      now = new Date('2026-12-16T19:30:00.000Z');
    expect(roundTrip(path, text)).toBe(text);
    const s = normalizeSession(JSON.parse(text), idFromPath(path)) as Session;
    const d = draftFrom({ coach: fixtureCoach(), S: [s], draftId: null }, s) as RunDraft;
    d.rpe = 8;
    const saved = runSession(fixtureCoach(), d, s, now) as Session;
    expect(serializeSession(saved)).toBe(importedRun('2026-12-16', 8, now.toISOString()));
  });
});
