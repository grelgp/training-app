// French, the app's default language, and the switch to English. The other unit tests check the
// English wording; these check the French one and what must not change with the language.

import { afterEach, describe, expect, it } from 'vitest';
import { profileText } from '../../src/core/coach';
import { fmtD } from '../../src/core/dates';
import { mkEx, paceInfo } from '../../src/core/draft';
import type { RunDraft } from '../../src/core/draft';
import { fmtSet, kindName, lab, ratingLine, runLabel, runLine, runName, summary, title, unitName } from '../../src/core/format';
import { DEFAULT_LANG, dec, lang, locale, pl, setLang, tr } from '../../src/core/i18n';
import { exportText, goalRows } from '../../src/core/progress';
import { commitMessage, serializeSession } from '../../src/core/session';
import type { Session } from '../../src/core/types';
import { kgS } from '../../src/core/util';
import { Store } from '../../src/data/store';
import { NO_TOKEN, SyncEngine, ago, changes, coachNoteText, problemFor, statusText } from '../../src/data/sync';
import { GitHubError } from '../../src/data/github';
import { FakeGitHub } from '../support/fake-github';
import { fixtureCoach, fixtureSessions, repoFiles } from '../support/fixtures';

/** French spacing (no-break spaces before : ; ? ! and inside « ») read as plain spaces. */
const sp = (s: string | null | undefined): string => String(s ?? '').replace(/[\u00a0\u202f]/g, ' ');

afterEach(() => {
  setLang('fr');
});

describe('language', () => {
  it('is French by default, and English only when chosen', () => {
    expect(DEFAULT_LANG).toBe('fr');
    expect(lang()).toBe('fr');
    expect(locale()).toBe('fr-FR');
    // Nothing stored yet, or something unknown: French.
    expect(setLang(undefined)).toBe('fr');
    expect(setLang('de')).toBe('fr');
    expect(setLang('en')).toBe('en');
    expect(locale()).toBe('en-GB');
    expect(tr('Rest day', 'Jour de repos')).toBe('Rest day');
    expect(setLang('fr')).toBe('fr');
    expect(tr('Rest day', 'Jour de repos')).toBe('Jour de repos');
  });

  it('follows French typography and plurals', () => {
    expect(tr('', 'Couru avec ta montre ?')).toBe('Couru avec ta montre\u202f?');
    expect(tr('', 'Objectif dépassé : continue')).toBe('Objectif dépassé\u00a0: continue');
    expect(tr('', 'Un exercice « Muscle-up »')).toBe('Un exercice «\u00a0Muscle-up\u00a0»');
    // 0 and 1 are singular in French, only 1 in English.
    expect([0, 1, 2].map((n) => pl(n, 'set', 'sets', 'série', 'séries'))).toEqual(['série', 'série', 'séries']);
    setLang('en');
    expect([0, 1, 2].map((n) => pl(n, 'set', 'sets', 'série', 'séries'))).toEqual(['sets', 'set', 'sets']);
    expect(tr('Ran with your watch?', '')).toBe('Ran with your watch?');
  });

  it('writes decimals with a comma in French', () => {
    expect(dec(62.5)).toBe('62,5');
    expect(kgS(52.5)).toBe('52,5');
    expect(kgS(60)).toBe('60');
    setLang('en');
    expect(kgS(52.5)).toBe('52.5');
  });
});

describe('French wording', () => {
  it('formats dates, sets, runs and summaries', () => {
    expect(fmtD('2026-12-07')).toBe('lun. 7 déc.');
    expect(fmtSet({ reps: 8 }, 'reps', 'cal')).toBe('PDC×8');
    expect(fmtSet({ kg: 52.5, reps: 5 }, 'reps', 'gym')).toBe('52,5×5');
    expect(runLine({ type: 'Easy', km: 6.5, sec: 2340, hr: 142 })).toBe('6,5 km en 39:00 · 6:00 /km · FC 142');
    expect(runLine({ type: 'Intervals', reps: 5, km: 1, sec: 236 })).toBe('5 × 1000 m, moy. 3:56 · 3:56 /km');
    const s = { kind: 'gym', tpl: 'Gym A', ex: ['A', 'B', 'C', 'D'].map((name) => ({ name, unit: 'reps', sets: [{ kg: 10, reps: 10 }] })) };
    expect(summary(s as unknown as Session)).toBe('A 10×10 · B 10×10 · C 10×10 · +1 autre');
    expect(profileText({ age: 31, heightCm: 168, weightKg: 62.5 })).toBe('31 ans · 168 cm · 62,5 kg');
  });

  it("shows the app's own names in French, and the coach's names as they are", () => {
    expect(['Free', 'Run', 'Boxing', 'Other sport', 'MTB', 'Other', 'Padel', 'Gym A'].map(lab)).toEqual([
      'Séance libre',
      'Course',
      'Boxe',
      'Autre sport',
      'VTT',
      'Autre',
      'Padel',
      'Gym A',
    ]);
    expect(['Intervals', 'Easy', 'Tempo', '5 km test', '8 km test', 'Hill repeats'].map(runName)).toEqual([
      'Fractionné',
      'Footing',
      'Tempo',
      'Test 5 km',
      'Test 8 km',
      'Hill repeats',
    ]);
    expect([runLabel('Easy'), runLabel('Other')]).toEqual(['Footing', 'Autre course']);
    expect((['run', 'gym', 'cal', 'box', 'oth'] as const).map(kindName)).toEqual(['Course', 'Muscu', 'Cali', 'Boxe', 'Autre']);
    expect((['reps', 'sec', 'm'] as const).map(unitName)).toEqual(['rép.', 's', 'm']);
    const run = { kind: 'run', tpl: 'Run', run: { type: 'Intervals', km: 0.8, sec: 180 } } as Session;
    expect([title(run), title({ kind: 'box', tpl: 'Boxing' } as Session), title({ kind: 'oth', tpl: 'MTB' } as Session)]).toEqual([
      'Fractionné',
      'Boxe',
      'VTT',
    ]);
    setLang('en');
    expect([lab('Free'), runName('Intervals'), runLabel('Easy'), title(run)]).toEqual(['Free workout', 'Intervals', 'Easy run', 'Intervals']);
  });

  it('gives hints, tips and pace feedback in French', () => {
    const c = { coach: fixtureCoach(), S: fixtureSessions() };
    const bench = mkEx(c, 'Bench press', c.coach.templates['Gym A']?.ex[0] ?? null, 'Gym A');
    expect(sp(bench.last)).toBe('lun. 7 déc. : 50×5 ×3');
    expect(sp(bench.tip)).toBe('Claude : Add 2.5 kg, keep 5 reps.');
    const dip = mkEx(c, 'Dip', null, 'Gym A');
    expect(sp(dip.last)).toBe('(Cal push) ven. 11 déc. : +5×6, PDC×8 ×2');
    const msg = (o: Partial<RunDraft>) =>
      sp(paceInfo(c.coach, { type: 'Easy', km: '', reps: '', rm: '', mm: '', ss: '', ...o } as RunDraft)?.msg);
    expect(msg({ km: '6.5', mm: '39', ss: '0' })).toBe('Pile dans la zone facile');
    expect(msg({ km: '6,5', mm: '33', ss: '0' })).toBe('Plus rapide que l’allure facile : reste lent les jours faciles');
    expect(msg({ type: 'Intervals', rm: '1000', mm: '4', ss: '20' })).toBe('Plus lent que la cible (3:55–4:05 /km)');
    expect(msg({ type: '5 km test', km: '5', mm: '22', ss: '0' })).toBe('Sous l’objectif de 22:30');
  });

  it('shows the goals and copies the log in French', () => {
    const c = fixtureCoach(),
      S = fixtureSessions();
    expect(goalRows(c, S).map((r) => [r.g, r.v, r.c].map(sp))).toEqual([
      ['objectif 22:30', '23:10', 'encore 0:40 · dim. 13 déc.'],
      ['objectif 80 kg', '58,3 kg', 'encore 21,7 kg · avec 50×5 le lun. 7 déc.'],
      ['objectif : première rép.', 'Pas encore', 'Note un exercice « Muscle-up » dès ta première rép.'],
      ['meilleure série', '8 rép.', 'ven. 11 déc.'],
      ['objectif 60 s', '30 s', 'encore 30 s'],
    ]);
    expect(goalRows(c, []).map((r) => sp(r.c))).toEqual([
      'Note ta première course (Test 5 km) pour la voir ici',
      'Note des séries de bench press pour le voir ici',
      'Note un exercice « Muscle-up » dès ta première rép.',
      'Note des séries de dip pour le voir ici',
      'Note tes maintiens pour le voir ici',
    ]);
    expect(sp(exportText(c, S, '2026-12-16')).split('\n').slice(0, 14)).toEqual([
      'Journal d’entraînement · exporté le mer. 16 déc. 2026 · 6 séances, les plus récentes d’abord',
      'Plan : Lun Gym A + Boxe · Mar Fractionné · Mer Gym B + Boxe · Jeu Footing + Cal push · Ven Boxe · Sam Tempo · Dim repos',
      'Profil : 31 ans · 168 cm · 62,5 kg',
      'Objectifs : 5 km test en moins de 22:30 · Bench press 80 kg · Muscle-up · Dips · Wall handstand 60 s',
      'Format : kg×rép., « ×3 » = 3 séries identiques, PDC = poids du corps, +kg = lest, RPE = effort 1–10',
      '',
      'Semaine du 7 déc. 2026 : course 2, muscu 2, cali 1, boxe 1, autre 0',
      '2026-12-13 dim. · Course Test 5 km · 35 min · RPE 9 · 5 km en 23:10 · 4:38 /km',
      '2026-12-12 sam. · Boxe · 30 min · RPE 7',
      '  Note : Jab and footwork.',
      '2026-12-11 ven. · Cal push · 40 min · RPE 7',
      '  Wall handstand hold : 25 s, 30 s',
      '  Dip : +5×6, PDC×8 ×2',
      '2026-12-10 jeu. · Course Footing · 45 min · RPE 4 · 6,5 km en 39:00 · 6:00 /km · FC 142',
    ]);
  });
});

describe('an exercise\'s effort and note', () => {
  it('reads with a decimal comma and « » in French', () => {
    const e = { rpe: 8.5, notes: 'dos\nfatigué' };
    expect(sp(ratingLine(e))).toBe('effort 8,5 · « dos fatigué »');
    expect(ratingLine({ rpe: 8 }, ' · ')).toBe(' · effort 8');
    expect(ratingLine({ notes: ' ' }, ' · ')).toBe('');
    setLang('en');
    expect(ratingLine(e)).toBe('effort 8.5 · “dos fatigué”');
  });

  it('goes in the copied log', () => {
    const S = fixtureSessions();
    Object.assign(S.find((s) => s.tpl === 'Cal push')!.ex![1]!, { rpe: 9 });
    expect(sp(exportText(fixtureCoach(), S, '2026-12-16'))).toContain('\n  Dip : +5×6, PDC×8 ×2 · effort 9\n');
  });
});

describe('sync in French', () => {
  it('shows the status line in French', () => {
    const base = { busy: false, pending: 0, problem: null, lastOk: 1_000_000 };
    expect(statusText({ ...base, busy: true }, 0)).toBe('Synchro…');
    expect(statusText(base, 1_000_000 + 20_000)).toBe('Synchro à l’instant');
    expect(statusText(base, 1_000_000 + 2 * 60_000)).toBe('Synchro il y a 2 min');
    expect(statusText({ ...base, pending: 3 }, 0)).toBe('3 en attente');
    expect(statusText({ ...base, pending: 1, problem: problemFor(new GitHubError('network', 0, 'x'), null) }, 0)).toBe(
      'Hors ligne · 1 en attente',
    );
    expect(statusText({ ...base, problem: NO_TOKEN }, 0)).toBe('Non connecté');
    expect(statusText({ ...base, lastOk: null }, 0)).toBe('Pas encore synchronisé');
    expect([ago(5 * 3_600_000), ago(3 * 86_400_000), changes(1), changes(2)]).toEqual([
      'il y a 5 h',
      'il y a 3 jours',
      '1 modification',
      '2 modifications',
    ]);
  });

  it('words a problem in the language in use when it is shown, not when it happened', () => {
    const p = problemFor(new GitHubError('forbidden', 403, 'x'), { owner: 'tester', repo: 'training-data', token: 't' });
    expect(sp(p.message)).toBe('Le token ne peut pas écrire dans tester/training-data. Donne-lui Contents: Read and write, puis relance la synchro.');
    setLang('en');
    expect(p.message).toBe("The token can't write to tester/training-data. Give it Contents: Read and write, then sync again.");
    expect(NO_TOKEN.message).toMatch(/^Add your GitHub token in Settings/);
  });

  it('keeps the coach.json warning as data, so it reads in either language', async () => {
    const gh = new FakeGitHub(repoFiles());
    const store = await Store.open('tt-i18n-1');
    await store.set('settings', { owner: gh.owner, repo: gh.repo, token: gh.token });
    const sync = new SyncEngine({ store, fetchFn: gh.fetch });
    await sync.run();
    gh.write('coach.json', '{ "msg": "oops", }');
    await sync.run();
    expect(store.get('coachWarning')).toMatchObject({ kind: 'error', have: true });
    expect(sp(sync.coachWarning)).toMatch(/^coach\.json contient une erreur \(.+\) : l’app garde la dernière copie valide\.$/);
    setLang('en');
    expect(sync.coachWarning).toMatch(/^coach\.json has an error \(.+\), so the app keeps using the last good copy\.$/);
    // A warning kept as text by an older version is shown as it is.
    expect(coachNoteText('Old warning.')).toBe('Old warning.');
  });

  it('writes the same files and commit messages in French as in English', () => {
    const s: Session = {
      v: 1,
      id: 'sfr0001',
      kind: 'gym',
      tpl: 'Free',
      date: '2026-12-16',
      min: 60,
      rpe: 7,
      notes: '',
      ex: [{ name: 'Bench press', unit: 'reps', sets: [{ kg: 52.5, reps: 5 }] }],
      savedAt: '2026-12-16T17:00:00.000Z',
    };
    const fr = [serializeSession(s), commitMessage('Log', s), commitMessage('Delete', { ...s, kind: 'box', tpl: 'Boxing' })];
    expect(fr[0]).toContain('"sets": [{ "kg": 52.5, "reps": 5 }]');
    expect(fr.slice(1)).toEqual(['Log Free workout 2026-12-16', 'Delete Boxing 2026-12-16']);
    setLang('en');
    expect([serializeSession(s), commitMessage('Log', s), commitMessage('Delete', { ...s, kind: 'box', tpl: 'Boxing' })]).toEqual(fr);
  });
});
