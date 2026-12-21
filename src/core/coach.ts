import { dow, monday } from './dates';
import { dec, tr } from './i18n';
import { isObj, toNum, toStr } from './util';
import { TARGET_KINDS, THEMES, UNITS } from './types';
import type { Coach, ExDef, Goal, GoalType, Kind, Next, PlanItem, Profile, RunType, Template, Theme, Unit } from './types';

const FREE: Template = { kind: 'gym', sub: 'Add your own exercises', ex: [] };

/** Run types offered before coach.json has been loaded (no paces: those come from the coach). */
const DEFAULT_RUN_TYPES: Record<string, RunType> = {
  Intervals: { plan: '' },
  Tempo: { plan: '' },
  Easy: { plan: '' },
  Trail: { plan: '' },
  Other: { plan: '' },
};

const GOAL_TYPES: readonly GoalType[] = ['runBest', 'e1rm', 'maxReps', 'maxSec'];

function planItem(x: unknown): PlanItem | null {
  if (!isObj(x) || typeof x.t !== 'string' || !x.t) return null;
  return typeof x.r === 'string' && x.r ? { t: x.t, r: x.r } : { t: x.t };
}

const planDay = (x: unknown): PlanItem[] | null =>
  Array.isArray(x) ? x.map(planItem).filter((p): p is PlanItem => !!p) : null;

function exDef(e: unknown): ExDef | null {
  if (!Array.isArray(e) || typeof e[0] !== 'string' || !e[0].trim()) return null;
  const unit = UNITS.includes(e[4] as Unit) ? (e[4] as Unit) : undefined;
  const def: ExDef = [e[0].trim(), Math.max(1, Math.round(toNum(e[1]) ?? 3)), toStr(e[2]), toStr(e[3])];
  if (unit) def.push(unit);
  return def;
}

function template(x: unknown): Template | null {
  if (!isObj(x)) return null;
  return {
    kind: x.kind === 'cal' ? 'cal' : 'gym',
    sub: toStr(x.sub),
    ex: Array.isArray(x.ex) ? x.ex.map(exDef).filter((d): d is ExDef => !!d) : [],
  };
}

function runType(x: unknown): RunType | null {
  if (!isObj(x)) return null;
  const r: RunType = { plan: toStr(x.plan) };
  for (const k of ['lo', 'hi', 'min', 'goal', 'km'] as const) {
    const n = toNum(x[k]);
    if (n !== undefined && n > 0) r[k] = n;
  }
  if (x.easy === true || x.easy === 1) r.easy = true;
  return r;
}

function goal(x: unknown): Goal | null {
  if (!isObj(x) || !GOAL_TYPES.includes(x.type as GoalType)) return null;
  const g: Goal = { label: toStr(x.label), type: x.type as GoalType };
  if (typeof x.run === 'string') g.run = x.run;
  if (typeof x.exercise === 'string') g.exercise = x.exercise;
  for (const k of ['goalSec', 'goalKg', 'goal'] as const) {
    const n = toNum(x[k]);
    if (n !== undefined && n > 0) g[k] = n;
  }
  if (g.type === 'runBest' ? !g.run : !g.exercise) return null;
  if (!g.label) g.label = g.run || g.exercise || '';
  return g;
}

function next(x: unknown): Next | null {
  if (!isObj(x)) return null;
  const n: Next = {};
  for (const k of ['sets', 'kg', 'reps'] as const) {
    const v = toNum(x[k]);
    if (v !== undefined && v > 0) n[k] = v;
  }
  if (typeof x.note === 'string' && x.note.trim()) n.note = x.note.trim();
  return n;
}

function profile(x: unknown): Profile {
  const p: Profile = {};
  if (isObj(x))
    for (const k of ['age', 'heightCm', 'weightKg'] as const) {
      const n = toNum(x[k]);
      if (n !== undefined && n > 0) p[k] = n;
    }
  return p;
}

/** A known colour name, any case ("Purple" → purple), else undefined. */
export function themeName(x: unknown): Theme | undefined {
  const t = typeof x === 'string' ? x.trim().toLowerCase() : '';
  return THEMES.find((k) => k === t);
}

/** The profile in a few words, `31 y · 168 cm · 62.5 kg` (`31 ans · 168 cm · 62,5 kg`), or '' when there is none. */
export function profileText(p: Profile): string {
  return [p.age && p.age + tr(' y', ' ans'), p.heightCm && dec(p.heightCm) + ' cm', p.weightKg && dec(p.weightKg) + ' kg']
    .filter(Boolean)
    .join(' · ');
}

function entries<T>(x: unknown, f: (v: unknown) => T | null): Record<string, T> {
  const out: Record<string, T> = {};
  if (isObj(x))
    for (const [k, v] of Object.entries(x)) {
      const t = f(v);
      if (t) out[k] = t;
    }
  return out;
}

/**
 * Turn whatever coach.json holds into a usable Coach. Tolerant on purpose: a bad entry is skipped,
 * a missing section gets an empty default, so one typo never breaks the app.
 */
export function normalizeCoach(raw: unknown): Coach {
  const o = isObj(raw) ? raw : {};
  const t = isObj(o.targets) ? o.targets : {};
  const targets = {} as Coach['targets'];
  for (const k of TARGET_KINDS) targets[k] = Math.max(0, Math.round(toNum(t[k]) ?? 0));
  const pd = Array.isArray(o.planDefault) ? o.planDefault : [];
  const plan: Coach['plan'] = {};
  if (isObj(o.plan))
    for (const [wk, days] of Object.entries(o.plan))
      if (/^\d{4}-\d{2}-\d{2}$/.test(wk) && Array.isArray(days))
        plan[wk] = Array.from({ length: 7 }, (_, i) => planDay(days[i]));
  const templates = entries(o.templates, template);
  if (!templates.Free) templates.Free = FREE;
  const runTypes = entries(o.runTypes, runType);
  const theme = themeName(o.theme);
  return {
    msg: toStr(o.msg).trim(),
    updated: toStr(o.updated),
    targets,
    planDefault: Array.from({ length: 7 }, (_, i) => planDay(pd[i]) ?? []),
    plan,
    templates,
    runTypes: Object.keys(runTypes).length ? runTypes : { ...DEFAULT_RUN_TYPES },
    goals: Array.isArray(o.goals) ? o.goals.map(goal).filter((g): g is Goal => !!g) : [],
    next: entries(o.next, next),
    profile: profile(o.profile),
    ...(theme ? { theme } : {}),
  };
}

export const EMPTY_COACH: Coach = normalizeCoach({});

export type CoachParse = { ok: true; raw: Record<string, unknown> } | { ok: false; error: string };

/** coach.json must at least be valid JSON holding an object; otherwise the last good copy is kept. */
export function parseCoach(text: string): CoachParse {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : tr('invalid JSON', 'JSON invalide') };
  }
  return isObj(raw) ? { ok: true, raw } : { ok: false, error: tr('the file must hold one JSON object', 'le fichier doit contenir un seul objet JSON') };
}

/** A plan item the app can show: a known run type, boxing, or a known template. */
export const okP = (c: Coach, x: PlanItem): boolean =>
  x.t === 'Run' ? !!(x.r && c.runTypes[x.r]) : x.t === 'Boxing' || !!c.templates[x.t];

/** Planned items for a date: that week's entry in coach.plan if it has the day, else planDefault. */
export function planFor(c: Coach, d: string): PlanItem[] {
  const w = c.plan[monday(d)],
    p = w ? w[dow(d)] : null;
  const q = Array.isArray(p) ? p : c.planDefault[dow(d)];
  return (q || []).filter((x) => okP(c, x));
}

export const pkind = (c: Coach, p: PlanItem): Kind =>
  p.t === 'Run' ? 'run' : p.t === 'Boxing' ? 'box' : (c.templates[p.t]?.kind ?? 'gym');

export const tplEx = (c: Coach, name: string): ExDef[] => c.templates[name]?.ex ?? [];
export const cNext = (c: Coach, key: string): Next | null => c.next[key] ?? null;
