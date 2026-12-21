// The exercise picker on the workout screen: every exercise name the app knows (coach.json's
// templates, past sessions, a few suggestions), in groups (recent, each template, others, all),
// and a search that ignores case, accents and hyphens.

import { extraNames } from './draft';
import { lang, tr } from './i18n';
import type { Coach, ExDef, ExRec, Session } from './types';

export interface PickGroup {
  /** 'recent', 'other', 'all', or 't:' + a template name. */
  id: string;
  label: string;
  names: string[];
}

/** How many names the Recent group shows. */
export const RECENT_MAX = 15;

/** Lower case, no accents, words split on anything but letters and digits: "Chest-to-bar" → "chest to bar". */
export const fold = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

const collator = (): Intl.Collator => new Intl.Collator(lang() === 'fr' ? 'fr' : 'en', { sensitivity: 'base', numeric: true });

const uniq = (a: string[]): string[] => [...new Set(a)];

/** Exercise names of past sessions, the newest first. */
export function recentNames(S: Session[], max = RECENT_MAX): string[] {
  const out: string[] = [];
  for (const s of S)
    for (const e of s.ex ?? []) {
      if (!out.includes(e.name)) out.push(e.name);
      if (out.length >= max) return out;
    }
  return out;
}

/** Templates with exercises, in coach.json's order, without Free. */
const tplList = (c: Coach): [string, ExDef[]][] =>
  Object.entries(c.templates)
    .filter(([n, t]) => n !== 'Free' && t.ex.length > 0)
    .map(([n, t]) => [n, t.ex]);

/** Every name the picker offers, A to Z: templates, past sessions, suggestions, and `more` (names just created). */
export function allNames(c: Coach, S: Session[], more: string[] = []): string[] {
  return uniq([
    ...tplList(c).flatMap(([, ex]) => ex.map((d) => d[0])),
    ...S.flatMap((s) => (s.ex ?? []).map((e) => e.name)),
    ...extraNames(),
    ...more,
  ]).sort(collator().compare);
}

/** Recent (when there are past sessions), each template, Others (names in no template) and All. */
export function pickGroups(c: Coach, S: Session[], more: string[] = []): PickGroup[] {
  const tpls = tplList(c),
    inTpl = new Set(tpls.flatMap(([, ex]) => ex.map((d) => d[0]))),
    all = allNames(c, S, more),
    recent = recentNames(S),
    other = all.filter((n) => !inTpl.has(n));
  const g: PickGroup[] = [];
  if (recent.length) g.push({ id: 'recent', label: tr('Recent', 'Récents'), names: recent });
  for (const [n, ex] of tpls) g.push({ id: 't:' + n, label: n, names: uniq(ex.map((d) => d[0])) });
  if (other.length) g.push({ id: 'other', label: tr('Others', 'Autres'), names: other });
  g.push({ id: 'all', label: tr('All', 'Tous'), names: all });
  return g;
}

/**
 * Names matching the search: every word typed is in the name (or the whole search is, spaces and
 * hyphens aside: "pullup" finds "Pull-up"). Names that start with it come first, then names with
 * a word that starts with it, then the rest, A to Z.
 */
export function searchNames(names: string[], q: string): string[] {
  const f = fold(q);
  if (!f) return [];
  const words = f.split(' '),
    flat = f.replace(/ /g, ''),
    first = words[0] as string,
    hits: [number, string][] = [];
  for (const n of names) {
    const h = fold(n),
      hw = h.split(' ');
    if (!words.every((w) => h.includes(w)) && !hw.join('').includes(flat)) continue;
    // From word k on, spaces aside: does it start with the search?
    const from = (k: number): boolean => hw.slice(k).join('').startsWith(flat);
    hits.push([h.startsWith(f) || from(0) ? 0 : hw.some((w, k) => w.startsWith(first) || from(k)) ? 1 : 2, n]);
  }
  const cmp = collator().compare;
  return hits.sort((a, b) => a[0] - b[0] || cmp(a[1], b[1])).map((x) => x[1]);
}

/** The known name the search spells, case, accents and hyphens aside ("dips" → "Dips"). */
export const sameName = (names: string[], q: string): string | undefined => {
  const f = fold(q);
  return f ? names.find((n) => fold(n) === f) : undefined;
};

/** A new exercise's name as typed: spaces tidied, a capital first letter. */
export function newName(q: string): string {
  const s = q.trim().replace(/\s+/g, ' ');
  return s.charAt(0).toLocaleUpperCase() + s.slice(1);
}

/** The latest session of each exercise name, leaving out the session being edited. */
export function lastDone(S: Session[], skipId?: string | null): Map<string, { s: Session; e: ExRec }> {
  const m = new Map<string, { s: Session; e: ExRec }>();
  for (const s of S) {
    if (skipId && s.id === skipId) continue;
    for (const e of s.ex ?? []) if (!m.has(e.name)) m.set(e.name, { s, e });
  }
  return m;
}

/**
 * The exercise's line in a template, for its sets, target, rest and unit: the workout's own
 * template first, else the first template that has it. Null for an exercise in no template.
 */
export function findDef(c: Coach, name: string, tpl: string): { def: ExDef; tpl: string } | null {
  const own = c.templates[tpl]?.ex.find((d) => d[0] === name);
  if (own) return { def: own, tpl };
  for (const [n, ex] of tplList(c)) {
    const d = ex.find((x) => x[0] === name);
    if (d) return { def: d, tpl: n };
  }
  return null;
}
