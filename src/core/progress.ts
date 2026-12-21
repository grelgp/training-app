// Progress screen numbers and "Copy log as text" (ported from vStats and exportText).

import { profileText } from './coach';
import { addDays, fmtD, monday } from './dates';
import { e1rm, fmtSet, mmss, runLine, setsLine, title } from './format';
import { kgS, lcFirst } from './util';
import { TARGET_KINDS } from './types';
import type { Coach, Goal, Kind, Session, SetRec, TargetKind } from './types';

export function bestRun(S: Session[], type: string): Session | null {
  let b: Session | null = null;
  for (const s of S)
    if (s.kind === 'run' && s.run && s.run.type === type && s.run.sec > 0 && (!b || s.run.sec < (b.run?.sec ?? 0)))
      b = s;
  return b;
}

export interface Best {
  v: number;
  s: Session;
  x: SetRec;
}

export function bestSet(S: Session[], name: string, f: (x: SetRec) => number): Best | null {
  let b: Best | null = null;
  for (const s of S)
    for (const e of s.ex || [])
      if (e.name === name)
        for (const x of e.sets || []) {
          const v = f(x);
          if (v > 0 && (!b || v > b.v)) b = { v, s, x };
        }
  return b;
}

export interface GoalRow {
  /** label, goal text, value, progress 0–1 (null = no bar), caption */
  l: string;
  g: string;
  v: string;
  p: number | null;
  c: string;
}

function goalRow(S: Session[], g: Goal): GoalRow | null {
  if (g.type === 'runBest' && g.run) {
    const b = bestRun(S, g.run),
      sec = b?.run?.sec ?? 0,
      goal = g.goalSec;
    return {
      l: g.label,
      g: goal ? 'goal ' + mmss(goal) : 'best time',
      v: b ? mmss(sec) : '—',
      p: goal ? (b ? goal / sec : 0) : null,
      c: b
        ? goal
          ? sec <= goal
            ? 'Goal reached'
            : mmss(sec - goal) + ' to go · ' + fmtD(b.date)
          : fmtD(b.date)
        : 'Log your first ' + g.run + ' run to see it here',
    };
  }
  const ex = g.exercise;
  if (!ex) return null;
  if (g.type === 'e1rm') {
    const b = bestSet(S, ex, (x) => e1rm(x.kg || 0, x.reps || 0)),
      goal = g.goalKg;
    return {
      l: g.label,
      g: goal ? 'goal ' + goal + ' kg' : 'best estimate',
      v: b ? kgS(b.v) + ' kg' : '—',
      p: goal ? (b ? b.v / goal : 0) : null,
      c: b
        ? goal && b.v >= goal
          ? 'Goal reached'
          : (goal ? kgS(goal - b.v) + ' kg to go · ' : '') +
            'from ' +
            fmtSet(b.x, 'reps', 'gym') +
            ' on ' +
            fmtD(b.s.date)
        : 'Log ' + lcFirst(ex) + ' sets to see it here',
    };
  }
  if (g.type === 'maxReps') {
    const b = bestSet(S, ex, (x) => x.reps || 0),
      goal = g.goal;
    if (goal === 1)
      return {
        l: g.label,
        g: 'goal: first rep',
        v: b ? b.v + (b.v > 1 ? ' reps' : ' rep') : 'Not yet',
        p: b ? 1 : 0,
        c: b ? 'Best set · ' + fmtD(b.s.date) : `Log a "${ex}" exercise once you get one`,
      };
    return {
      l: g.label,
      g: goal ? 'goal ' + goal + ' reps' : 'best set',
      v: b ? b.v + ' reps' : '—',
      p: goal ? (b ? b.v / goal : 0) : null,
      c: b
        ? goal
          ? (b.v >= goal ? 'Goal reached' : goal - b.v + ' reps to go') + ' · ' + fmtD(b.s.date)
          : fmtD(b.s.date)
        : 'Log ' + lcFirst(ex) + ' sets to see it here',
    };
  }
  if (g.type === 'maxSec') {
    const b = bestSet(S, ex, (x) => x.sec || 0),
      goal = g.goal;
    return {
      l: g.label,
      g: goal ? 'goal ' + goal + ' s' : 'best hold',
      v: b ? b.v + ' s' : '—',
      p: goal ? (b ? b.v / goal : 0) : null,
      c: b
        ? goal
          ? b.v >= goal
            ? 'Goal reached'
            : goal - b.v + ' s to go'
          : fmtD(b.s.date)
        : 'Log your holds to see it here',
    };
  }
  return null;
}

export const goalRows = (c: Coach, S: Session[]): GoalRow[] =>
  c.goals.map((g) => goalRow(S, g)).filter((r): r is GoalRow => !!r);

export const MAIN_LIFTS = ['Bench press', 'Back squat', 'Deadlift', 'Leg press', 'Barbell row'];

/** Best estimated max (Epley, sets of 12 reps or fewer) per main lift, plus any lift with an e1rm goal. */
export function liftRows(c: Coach, S: Session[]): { name: string; b: Best }[] {
  const names = [...MAIN_LIFTS];
  for (const g of c.goals) if (g.type === 'e1rm' && g.exercise && !names.includes(g.exercise)) names.push(g.exercise);
  return names
    .map((name) => ({ name, b: bestSet(S, name, (x) => e1rm(x.kg || 0, x.reps || 0)) }))
    .filter((r): r is { name: string; b: Best } => !!r.b);
}

export function weekCounts(S: Session[], wk: string): Record<Kind, number> {
  const end = addDays(wk, 6),
    n: Record<Kind, number> = { gym: 0, cal: 0, run: 0, box: 0, oth: 0 };
  for (const s of S) if (s.date >= wk && s.date <= end) n[s.kind]++;
  return n;
}

/** Sessions per kind for the last `weeks` weeks, this week first. */
export function weekHistory(S: Session[], todayStr: string, weeks = 8): { w: string; n: Record<TargetKind, number> }[] {
  const w0 = monday(todayStr),
    rows = [];
  for (let k = 0; k < weeks; k++) {
    const w = addDays(w0, -7 * k),
      all = weekCounts(S, w),
      n = {} as Record<TargetKind, number>;
    for (const t of TARGET_KINDS) n[t] = all[t];
    rows.push({ w, n });
  }
  return rows;
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function goalText(g: Goal): string {
  if (g.type === 'runBest') return g.goalSec ? `${g.label} under ${mmss(g.goalSec)}` : g.label;
  if (g.type === 'e1rm') return g.goalKg ? `${g.exercise} ${g.goalKg} kg` : g.label;
  if (g.type === 'maxSec') return g.goal ? `${g.label} ${g.goal} s` : g.label;
  return g.goal && g.goal > 1 ? `${g.label} ${g.goal} reps` : g.label;
}

/** The log as plain text, newest first, in the prototype's format. Plan and goals come from coach.json. */
export function exportText(c: Coach, S: Session[], todayStr: string): string {
  const plan = c.planDefault
    .map((day, i) => DAYS[i] + ' ' + (day.length ? day.map((p) => (p.r ? p.r + ' run' : p.t)).join(' + ') : 'rest'))
    .join(' · ');
  const L = [
    `Training log · exported ${fmtD(todayStr, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} · ${S.length} sessions, newest first`,
    'Plan: ' + plan,
  ];
  const pr = profileText(c.profile);
  if (pr) L.push('Profile: ' + pr);
  if (c.goals.length) L.push('Goals: ' + c.goals.map(goalText).join(' · '));
  L.push('Format: kg×reps, "×3" = 3 identical sets, BW = bodyweight, +kg = added weight, RPE = effort 1–10');
  let wk = '';
  for (const s of S) {
    const w = monday(s.date);
    if (w !== wk) {
      wk = w;
      const n = weekCounts(S, w);
      L.push(
        '',
        `Week of ${fmtD(w, { day: 'numeric', month: 'short', year: 'numeric' })}: run ${n.run}, gym ${n.gym}, cali ${n.cal}, boxing ${n.box}, other ${n.oth}`,
      );
    }
    L.push(
      [
        s.date + ' ' + fmtD(s.date, { weekday: 'short' }),
        s.kind === 'run' ? 'Run ' + title(s) : title(s),
        s.min ? s.min + ' min' : '',
        s.rpe ? 'RPE ' + s.rpe : '',
        s.kind === 'run' ? runLine(s.run) : '',
      ]
        .filter(Boolean)
        .join(' · '),
    );
    for (const e of s.ex || []) L.push('  ' + e.name + ': ' + setsLine(e, s.kind));
    if (s.notes) L.push('  Note: ' + String(s.notes).replace(/\s+/g, ' '));
  }
  return L.join('\n');
}
