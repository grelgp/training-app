// Workout drafts: what the gym/cal editor and the run screen edit before a session is saved.
// Ported from the prototype (prevFor, mkEx, build, setRunType, buildRun, draftFrom, tick…).

import { cNext, tplEx } from './coach';
import { today, fmtD } from './dates';
import { lab, mmss, ratingLine, setsLine } from './format';
import { dec, lang, tr } from './i18n';
import { newId, num, pad } from './util';
import { UNITS } from './types';
import type { Coach, ExDef, ExRec, Session, Unit } from './types';
import type { Rest } from './timer';

export interface DSet {
  kg: string;
  v: string;
  /** Grey hints shown as placeholders. */
  hk: string;
  hv: string;
  done: boolean;
}

export interface DEx {
  name: string;
  unit: Unit;
  target: string;
  rest: string;
  /** Rest length in seconds once changed with − and + during the workout. */
  restSec?: number;
  last: string;
  tip: string;
  sets: DSet[];
  /** Neighbours with the same number are one superset (see `supersets`). */
  ss?: number;
  /** The superset was split during the workout: its exercises show and rest on their own. */
  apart?: boolean;
  /** This exercise's own effort and note, both optional. */
  rpe?: number | null;
  notes?: string;
  /** Its effort and note panel is open. */
  rate?: boolean;
}

interface DraftBase {
  id: string;
  date: string;
  min: string;
  rpe: number | null;
  notes: string;
  /** True when editing a saved session. */
  editing: boolean;
  start: number | null;
  lastTick: number;
  /** Last change, ms. */
  t?: number;
}

export interface GymDraft extends DraftBase {
  kind: 'gym' | 'cal';
  tpl: string;
  ex: DEx[];
  /** The rest countdown since the last ticked set. */
  rest?: Rest | null;
}

export interface RunDraft extends DraftBase {
  kind: 'run';
  tpl: 'Run';
  type: string;
  hr: string;
  km: string;
  reps: string;
  /** Interval rep distance in metres. */
  rm: string;
  mm: string;
  ss: string;
}

export type Draft = GymDraft | RunDraft;

/** Boxing and other-sport sheet. */
export interface QuickDraft {
  id: string;
  kind: 'box' | 'oth';
  tpl: string;
  date: string;
  min: string;
  rpe: number | null;
  notes: string;
  edit?: boolean;
  orig?: Session;
}

export interface Ctx {
  coach: Coach;
  /** All sessions, newest first. */
  S: Session[];
  /** The session being edited, left out of "last time" lookups. */
  draftId?: string | null;
}

/** Extra names for the add-exercise autocomplete, in the app's language. */
const EXTRA_EN = [
  'Pull-up',
  'Weighted pull-up',
  'Muscle-up',
  'Dip',
  'Weighted dip',
  'Push-up',
  'Weighted push-up',
  'Overhead press',
  'Hip thrust',
  'Walking lunge',
  'Plank',
  'L-sit',
  'Dead hang',
  'Ab wheel',
];
const EXTRA_FR = [
  'Tractions',
  'Tractions lestées',
  'Muscle-up',
  'Dips',
  'Dips lestés',
  'Pompes',
  'Pompes lestées',
  'Développé militaire',
  'Hip thrust',
  'Fentes marchées',
  'Gainage',
  'L-sit',
  'Suspension passive',
  'Roue abdominale',
];
export const extraNames = (): string[] => (lang() === 'fr' ? EXTRA_FR : EXTRA_EN);

/** The unit of an exercise new to this phone, from its name, in English or French. */
export const guessUnit = (n: string): Unit =>
  /hold|plank|l-sit|lean|\bhang\b|handstand(?!.*(push|hspu))|gainage|suspension|isométri|tenue|^(?!.*pompe).*(?:équilibre|planche)/i.test(n)
    ? 'sec'
    : /carry|sled|fermier|traîneau|portage/i.test(n)
      ? 'm'
      : 'reps';

// Supersets. In a template, an exercise whose rest text says "superset" is done straight before the
// next one. The app shows them as one block of rounds: one tick per round, then one rest.

/** "superset", "en superset avec les dips", "Super-set". */
export const isSuperset = (rest: string): boolean => /\bsuper[- ]?set/i.test(rest);

/** Each template exercise's superset number, undefined outside one. */
export function supersets(defs: ExDef[]): (number | undefined)[] {
  let n = 0,
    open = false;
  return defs.map((d, k) => {
    const chain = isSuperset(d[3]) && k < defs.length - 1,
      id = open ? n : chain ? ++n : undefined;
    open = chain;
    return id;
  });
}

const linked = (a: DEx | undefined, b: DEx | undefined): boolean => !!a && !!b && a.ss !== undefined && a.ss === b.ss;

/** Indices of exercise i and its superset partners, in order; [i] alone when it is in none, or when split. */
export function blockOf(d: GymDraft, i: number, split = false): number[] {
  const on = (a: number, b: number): boolean => linked(d.ex[a], d.ex[b]) && (split || (!d.ex[a]?.apart && !d.ex[b]?.apart));
  let a = i,
    b = i;
  while (on(a - 1, a)) a--;
  while (on(b, b + 1)) b++;
  return Array.from({ length: b - a + 1 }, (_, k) => a + k);
}

/** The workout as shown: each superset's exercises together, the others alone. */
export function blocks(d: GymDraft): number[][] {
  const out: number[][] = [];
  for (let i = 0; i < d.ex.length; i += (out.at(-1) as number[]).length) out.push(blockOf(d, i));
  return out;
}

/** The exercises of i's superset that have a set j: round j. They may not all have as many sets. */
export const roundOf = (d: GymDraft, i: number, j: number): number[] => blockOf(d, i).filter((k) => d.ex[k]?.sets[j]);

export const roundDone = (d: GymDraft, i: number, j: number): boolean => roundOf(d, i, j).every((k) => d.ex[k]?.sets[j]?.done);

/** The most sets an exercise of the block has: its rounds. */
export const rounds = (d: GymDraft, b: number[]): number => Math.max(0, ...b.map((k) => d.ex[k]?.sets.length ?? 0));

/**
 * Tick every set of round j, or untick them all when the round is done. Like `tick`, empty sets are
 * filled from their hints. When one has no count, nothing is ticked and its exercise is returned; else -1.
 */
export function tickRound(d: GymDraft, i: number, j: number, now: number = Date.now()): number {
  const r = roundOf(d, i, j),
    set = (k: number): DSet => d.ex[k]?.sets[j] as DSet;
  if (roundDone(d, i, j)) {
    for (const k of r) set(k).done = false;
    return -1;
  }
  const todo = r.filter((k) => !set(k).done),
    before = d.lastTick,
    miss = todo.filter((k) => !tick(d, k, j, true, now))[0];
  if (miss === undefined) return -1;
  for (const k of todo) set(k).done = false;
  d.lastTick = before;
  return miss;
}

/** One more round: first fill up exercises with fewer sets than the others, then one set each. */
export function addRound(d: GymDraft, i: number): void {
  const b = blockOf(d, i).map((k) => d.ex[k] as DEx),
    n = Math.max(...b.map((e) => e.sets.length)),
    short = b.filter((e) => e.sets.length < n);
  if (!short.length) for (const e of b) addSet(e);
  for (const e of short) while (e.sets.length < n) addSet(e);
}

/** Take the last round off. False when only one is left. */
export function removeRound(d: GymDraft, i: number): boolean {
  const b = blockOf(d, i),
    n = rounds(d, b);
  if (n <= 1) return false;
  for (const k of b) if (d.ex[k]?.sets.length === n) d.ex[k]?.sets.pop();
  return true;
}

/** Split a superset into exercises on their own, or put it back together. The ticks stay. */
export function splitBlock(d: GymDraft, i: number, apart: boolean): void {
  for (const k of blockOf(d, i, true)) (d.ex[k] as DEx).apart = apart;
}

/**
 * Move the workout's block `from` to place `to`, both as `blocks` counts them: a superset moves
 * whole. The running rest follows its exercise.
 */
export function moveBlock(d: GymDraft, from: number, to: number): void {
  const bs = blocks(d).map((b) => b.map((k) => d.ex[k] as DEx)),
    r = d.rest,
    own = r ? d.ex[r.i] : undefined;
  bs.splice(to, 0, ...bs.splice(from, 1));
  d.ex = bs.flat();
  if (r && own?.name === r.name) r.i = d.ex.indexOf(own);
}

interface Prev {
  s: Session;
  e: ExRec;
  same: boolean;
}

/** The latest session with this exercise, preferring one of the same template. */
export function prevFor(c: Ctx, name: string, tpl: string): Prev | null {
  let other: Prev | null = null;
  for (const s of c.S) {
    if (!s.ex || (c.draftId && s.id === c.draftId)) continue;
    const e = s.ex.find((x) => x.name === name);
    if (!e) continue;
    if (s.tpl === tpl) return { s, e, same: true };
    if (!other) other = { s, e, same: false };
  }
  return other;
}

/**
 * One exercise with its set rows and grey hints. Hint priority: coach.next["<tpl>|<name>"],
 * then the last session of the same template, then the template target.
 */
export function mkEx(c: Ctx, name: string, def: ExDef | null, tpl: string): DEx {
  const p = prevFor(c, name, tpl);
  const unit: Unit = (def && def[4]) || (p && p.e.unit) || guessUnit(name);
  const n = cNext(c.coach, tpl + '|' + name);
  const count = Math.max(
    1,
    n && n.sets && n.sets > 0
      ? Math.min(10, Math.round(n.sets))
      : p && p.same
        ? p.e.sets.length
        : def
          ? def[1]
          : p
            ? p.e.sets.length
            : 3,
  );
  const low = def ? parseInt(def[2]) : NaN,
    sets: DSet[] = [];
  for (let j = 0; j < count; j++) {
    const ps = p && p.same ? p.e.sets[j] || p.e.sets[p.e.sets.length - 1] : undefined;
    sets.push({
      kg: '',
      v: '',
      hk: n && n.kg && n.kg > 0 ? dec(n.kg) : ps && ps.kg && ps.kg > 0 ? dec(ps.kg) : '',
      hv:
        n && n.reps && n.reps > 0
          ? String(n.reps)
          : ps && ps[unit] != null
            ? String(ps[unit])
            : Number.isFinite(low)
              ? String(low)
              : '',
      done: false,
    });
  }
  let tip = '';
  if (p && p.same && unit === 'reps' && def) {
    const hi = Math.max(0, ...(def[2].match(/\d+/g) || []).map(Number));
    if (
      hi > 0 &&
      p.e.sets.length >= def[1] &&
      p.e.sets.every((x) => (x.reps || 0) >= hi) &&
      p.e.sets.some((x) => (x.kg || 0) > 0)
    )
      tip = tr('All reps done last time: try +2.5 kg', 'Toutes les rép. faites la dernière fois : essaie +2,5 kg');
  }
  if (n && n.note) tip = tr('Claude: ', 'Claude : ') + n.note;
  return {
    name,
    unit,
    target: def ? def[1] + ' × ' + def[2] : '',
    rest: def ? def[3] : '',
    last: p ? (p.same ? '' : '(' + lab(p.s.tpl) + ') ') + fmtD(p.s.date) + tr(': ', ' : ') + setsLine(p.e, p.s.kind) + ratingLine(p.e, ' · ') : '',
    tip,
    sets,
  };
}

/** A new gym or cal workout from a template, plus extra exercises from its last session. */
export function build(c: Ctx, name: string, now: number = Date.now(), date: string = today()): GymDraft {
  const t = c.coach.templates[name] ?? { kind: 'gym' as const, sub: '', ex: [] };
  const tex = t.ex,
    last = c.S.find((s) => s.tpl === name && s.ex);
  const extra = last?.ex ? last.ex.filter((e) => !tex.some((d) => d[0] === e.name)).map((e) => e.name) : [];
  const id = newId(now),
    cx = { ...c, draftId: id },
    ss = supersets(tex);
  return {
    id,
    kind: t.kind,
    tpl: name,
    date,
    min: '',
    rpe: null,
    notes: '',
    start: now,
    lastTick: 0,
    editing: false,
    ex: [...tex.map((d, k) => ({ ...mkEx(cx, d[0], d, name), ss: ss[k] })), ...extra.map((n) => mkEx(cx, n, null, name))],
  };
}

export function setRunType(c: Ctx, v: string, d: RunDraft): void {
  d.type = v;
  const P = c.coach.runTypes[v],
    last = c.S.find((s) => s.kind === 'run' && s.run && s.run.type === v && s.id !== d.id);
  if (v === 'Intervals') {
    if (!d.reps) d.reps = String(last?.run?.reps || 6);
    if (!d.rm) d.rm = String(last?.run ? Math.round(last.run.km * 1000) : 800);
  } else if (P?.km) d.km = String(P.km);
  else if (!d.km && last?.run) d.km = String(last.run.km);
}

export function buildRun(c: Ctx, type: string, now: number = Date.now(), date: string = today()): RunDraft {
  const d: RunDraft = {
    id: newId(now),
    kind: 'run',
    tpl: 'Run',
    type,
    date,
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
    start: now,
    lastTick: 0,
  };
  setRunType(c, type, d);
  return d;
}

/** A draft for editing a saved gym, cal or run session. */
export function draftFrom(c: Ctx, s: Session): Draft {
  const base = {
    id: s.id,
    date: s.date,
    min: s.min != null ? String(s.min) : '',
    rpe: s.rpe || null,
    notes: s.notes || '',
    editing: true,
    start: null,
    lastTick: 0,
  };
  if (s.kind === 'run') {
    const r = s.run || { type: 'Easy', km: 0, sec: 0 },
      iv = r.type === 'Intervals';
    return {
      ...base,
      kind: 'run',
      tpl: 'Run',
      type: r.type || 'Easy',
      hr: r.hr ? String(r.hr) : '',
      km: iv ? '' : String(r.km ?? ''),
      reps: iv ? String(r.reps ?? '') : '',
      rm: iv ? String(Math.round((r.km || 0) * 1000)) : '',
      mm: r.sec ? String(Math.floor(r.sec / 60)) : '',
      ss: r.sec ? pad(Math.round(r.sec % 60)) : '',
    };
  }
  const defs = tplEx(c.coach, s.tpl),
    ss = supersets(defs);
  return {
    ...base,
    kind: s.kind === 'cal' ? 'cal' : 'gym',
    tpl: s.tpl,
    ex: (s.ex || []).map((e) => {
      const u = e.unit || 'reps',
        k = defs.findIndex((x) => x[0] === e.name),
        d = defs[k];
      return {
        name: e.name,
        unit: u,
        target: d ? d[1] + ' × ' + d[2] : '',
        rest: d ? d[3] : '',
        last: '',
        tip: '',
        sets: (e.sets || []).map((x) => ({
          kg: x.kg && x.kg > 0 ? dec(x.kg) : '',
          v: x[u] != null ? String(x[u]) : '',
          hk: '',
          hv: '',
          done: true,
        })),
        ss: ss[k],
        rpe: e.rpe ?? null,
        notes: e.notes ?? '',
      };
    }),
  };
}

/** [ticked sets, all sets] */
export function counts(d: GymDraft): [number, number] {
  let t = 0,
    n = 0;
  for (const e of d.ex)
    for (const s of e.sets) {
      t++;
      if (s.done) n++;
    }
  return [n, t];
}

/** Default duration of a run: the whole session for paced workouts (warm-up included), else the run time. */
export function runMinDefault(c: Coach, d: RunDraft): number {
  const P = c.runTypes[d.type],
    sec = (num(d.mm) || 0) * 60 + (num(d.ss) || 0);
  if (P?.lo && P.min) return P.min;
  return sec > 0 ? Math.ceil(sec / 60) : P?.min || 40;
}

/** Tick or untick a set. An empty set is filled from its hint, or from the set above. False if it has no count. */
export function tick(d: GymDraft, i: number, j: number, only = false, now: number = Date.now()): boolean {
  const ss = d.ex[i]?.sets,
    s = ss?.[j];
  if (!ss || !s) return true;
  const p = ss[j - 1];
  if (s.done) {
    if (!only) s.done = false;
    return true;
  }
  if (s.kg === '') s.kg = s.hk !== '' ? s.hk : p && p.kg !== '' ? p.kg : '';
  if (s.v === '') s.v = s.hv !== '' ? s.hv : p && p.v !== '' ? p.v : '';
  if (!(num(s.v) > 0)) return false;
  s.done = true;
  d.lastTick = now;
  return true;
}

export function addSet(e: DEx): void {
  const l = e.sets[e.sets.length - 1];
  e.sets.push({
    kg: '',
    v: '',
    hk: l ? (l.kg !== '' ? l.kg : l.hk) : '',
    hv: l ? (l.v !== '' ? l.v : l.hv) : '',
    done: false,
  });
}

export function cycleUnit(e: DEx): void {
  e.unit = UNITS[(UNITS.indexOf(e.unit) + 1) % UNITS.length] as Unit;
}

/** Typing a value makes it the hint of the following empty sets. Returns the indices whose hint changed. */
export function typeValue(e: DEx, j: number, f: 'kg' | 'v', value: string): number[] {
  const s = e.sets[j];
  if (!s) return [];
  s[f] = value;
  const changed: number[] = [];
  if (value !== '') {
    const h = f === 'kg' ? 'hk' : 'hv';
    for (let k = j + 1; k < e.sets.length; k++) {
      const o = e.sets[k] as DSet;
      if (o.done || o[f] !== '') continue;
      o[h] = value;
      changed.push(k);
    }
  }
  return changed;
}

/** Live pace and feedback against the run type's lo/hi range or test goal. */
export function paceInfo(c: Coach, d: RunDraft): { p: number; msg: string } | null {
  const iv = d.type === 'Intervals',
    sec = (num(d.mm) || 0) * 60 + (num(d.ss) || 0),
    km = iv ? num(d.rm) / 1000 : num(d.km);
  if (!(sec > 0 && km > 0)) return null;
  const p = sec / km,
    P = c.runTypes[d.type];
  let msg = '';
  if (P?.easy)
    msg =
      P.lo && p < P.lo
        ? tr('Faster than easy pace: keep easy days slow', 'Plus rapide que l’allure facile : reste lent les jours faciles')
        : tr('Right in the easy zone', 'Pile dans la zone facile');
  else if (P?.lo) {
    const hi = P.hi ?? P.lo;
    msg =
      p <= hi
        ? p < P.lo - 8
          ? tr('Faster than target: make sure every rep can hold it', 'Plus rapide que la cible : il faut tenir ce rythme à chaque rép.')
          : tr('On target', 'Dans la cible')
        : tr('Slower than target (', 'Plus lent que la cible (') + mmss(P.lo) + '–' + mmss(hi) + ' /km)';
  } else if (P?.goal) {
    const proj = p * (P.km ?? km);
    msg =
      proj <= P.goal
        ? tr('Under the ' + mmss(P.goal) + ' goal', 'Sous l’objectif de ' + mmss(P.goal))
        : mmss(proj - P.goal) + tr(' slower than the ' + mmss(P.goal) + ' goal', ' de plus que l’objectif de ' + mmss(P.goal));
  }
  return { p, msg };
}
