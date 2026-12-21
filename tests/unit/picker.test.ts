import { beforeAll, describe, expect, it } from 'vitest';
import { setLang } from '../../src/core/i18n';
import { mkEx } from '../../src/core/draft';
import {
  RECENT_MAX,
  allNames,
  findDef,
  fold,
  lastDone,
  newName,
  pickGroups,
  recentNames,
  sameName,
  searchNames,
} from '../../src/core/picker';
import type { Session } from '../../src/core/types';
import { fixtureCoach, fixtureSessions } from '../support/fixtures';

beforeAll(() => {
  setLang('en');
});

describe('groups', () => {
  it('has Recent, each template but Free, Others and All, in that order', () => {
    const g = pickGroups(fixtureCoach(), fixtureSessions());
    expect(g.map((x) => x.id)).toEqual(['recent', 't:Gym A', 't:Gym B', 't:Cal push', 'other', 'all']);
    expect(g.map((x) => x.label)).toEqual(['Recent', 'Gym A', 'Gym B', 'Cal push', 'Others', 'All']);
  });

  it('lists recent names from the newest session down', () => {
    expect(recentNames(fixtureSessions())).toEqual([
      'Wall handstand hold',
      'Dip',
      'Leg curl',
      "Farmer's carry",
      'Bench press',
      'Seated row',
      'Face pull',
      'Biceps curl',
    ]);
    const many: Session[] = Array.from({ length: 30 }, (_, k) => ({
      v: 1,
      id: 's' + k,
      kind: 'gym',
      tpl: 'Free',
      date: '2026-12-01',
      min: 60,
      rpe: null,
      notes: '',
      savedAt: '',
      ex: [{ name: 'Lift ' + k, unit: 'reps', sets: [{ reps: 5 }] }],
    }));
    expect(recentNames(many)).toHaveLength(RECENT_MAX);
  });

  it('gives each template its own names, and Others the names in no template', () => {
    const g = pickGroups(fixtureCoach(), fixtureSessions());
    expect(g.find((x) => x.id === 't:Gym B')?.names).toEqual(['Back squat', 'Leg curl', "Farmer's carry"]);
    const other = g.find((x) => x.id === 'other')?.names ?? [];
    // From a past session, and from the suggestions.
    expect(other).toContain('Biceps curl');
    expect(other).toContain('Pull-up');
    expect(other).not.toContain('Bench press');
  });

  it('puts every name in All once, A to Z, with the names just created', () => {
    const all = allNames(fixtureCoach(), fixtureSessions(), ['Zercher squat']);
    expect(new Set(all).size).toBe(all.length);
    expect(all).toContain('Biceps curl');
    expect(all).toContain('Zercher squat');
    expect(all).toEqual([...all].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true })));
  });

  it('has no Recent group before the first session, and no Others when every name is in a template', () => {
    const g = pickGroups(fixtureCoach(), []);
    expect(g[0]?.id).toBe('t:Gym A');
    const c = fixtureCoach();
    c.templates = { Free: { kind: 'gym', sub: '', ex: [] } };
    const only = pickGroups(c, []);
    expect(only.map((x) => x.id)).toEqual(['other', 'all']);
  });

  it('suggests French names in French', () => {
    setLang('fr');
    try {
      const g = pickGroups(fixtureCoach(), fixtureSessions());
      expect(g.map((x) => x.label)).toEqual(['Récents', 'Gym A', 'Gym B', 'Cal push', 'Autres', 'Tous']);
      expect(g.find((x) => x.id === 'other')?.names).toContain('Tractions');
    } finally {
      setLang('en');
    }
  });
});

describe('search', () => {
  const names = ['Développé couché', 'Développé incliné haltères', 'Chest-to-bar pull-up', 'Pull-up', 'Dips', 'Dips lestés', 'Weighted dip', 'Rowing barre'];

  it('ignores case, accents and hyphens', () => {
    expect(fold('Développé  Couché')).toBe('developpe couche');
    expect(fold('Chest-to-bar pull-up')).toBe('chest to bar pull up');
    expect(searchNames(names, 'developpe')).toEqual(['Développé couché', 'Développé incliné haltères']);
    expect(searchNames(names, 'PULLUP')).toEqual(['Pull-up', 'Chest-to-bar pull-up']);
  });

  it('needs every word typed, in any order', () => {
    expect(searchNames(names, 'cou dev')).toEqual(['Développé couché']);
    expect(searchNames(names, 'dev halt')).toEqual(['Développé incliné haltères']);
    expect(searchNames(names, 'squat')).toEqual([]);
    expect(searchNames(names, '  ')).toEqual([]);
  });

  it('ranks names that start with it, then a word that starts with it, then the rest', () => {
    expect(searchNames(names, 'dip')).toEqual(['Dips', 'Dips lestés', 'Weighted dip']);
    expect(searchNames(names, 'up')).toEqual(['Chest-to-bar pull-up', 'Pull-up']);
    expect(searchNames(names, 'ar')).toEqual(['Chest-to-bar pull-up', 'Rowing barre']);
  });

  it('finds the known name a search spells', () => {
    expect(sameName(names, 'dips')).toBe('Dips');
    expect(sameName(names, 'developpe couche')).toBe('Développé couché');
    expect(sameName(names, 'pull up')).toBe('Pull-up');
    expect(sameName(names, 'dip')).toBeUndefined();
    expect(sameName(names, '')).toBeUndefined();
  });

  it('tidies a new name: spaces, and a capital first letter', () => {
    expect(newName('  pompes   diamant ')).toBe('Pompes diamant');
    expect(newName('élévations frontales')).toBe('Élévations frontales');
    expect(newName('Wall HSPU')).toBe('Wall HSPU');
    expect(newName('   ')).toBe('');
  });
});

describe('details on each row', () => {
  it('finds the latest session of each name, without the one being edited', () => {
    const S = fixtureSessions(),
      m = lastDone(S);
    expect(m.get('Dip')?.s.date).toBe('2026-12-11');
    expect(m.get('Bench press')?.s.date).toBe('2026-12-07');
    expect(m.has('Back squat')).toBe(false);
    const gymA = S.find((s) => s.tpl === 'Gym A');
    expect(lastDone(S, gymA?.id).has('Bench press')).toBe(false);
  });

  it('takes an exercise’s template line from the workout’s template, else the first that has it', () => {
    const c = fixtureCoach();
    expect(findDef(c, 'Dip', 'Cal push')?.tpl).toBe('Cal push');
    expect(findDef(c, 'Back squat', 'Free')).toEqual({ def: ['Back squat', 3, '6', '2–3\''], tpl: 'Gym B' });
    expect(findDef(c, 'Biceps curl', 'Gym A')).toBeNull();
  });

  it('gives an exercise added from another template its sets, target, rest and unit', () => {
    const c = { coach: fixtureCoach(), S: fixtureSessions() };
    const e = mkEx(c, "Farmer's carry", findDef(c.coach, "Farmer's carry", 'Free')?.def ?? null, 'Free');
    expect(e.unit).toBe('m');
    expect(e.target).toBe('2 × 30');
    expect(e.rest).toBe('60"');
    expect(e.sets).toHaveLength(2);
    expect(e.last).toBe('(Gym B) Wed 9 Dec: 24 kg × 30 m ×2');
  });
});
