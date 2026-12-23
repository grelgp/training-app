// Drafts → sessions in the exact schema (ported from saveGym, saveRun and the quick sheet).

import { runMinDefault } from './draft';
import type { GymDraft, QuickDraft, RunDraft } from './draft';
import { today } from './dates';
import { tr } from './i18n';
import { withExtras } from './session';
import { num, r1 } from './util';
import type { Coach, ExRec, RunRec, Session, SetRec } from './types';

const notesOf = (x: unknown): string => String(x || '').trim();
const needIntervals = (): string =>
  tr('Add reps, rep distance and time per rep.', 'Ajoute les répétitions, la distance et le temps par rép.');
const needRun = (): string => tr('Add distance and time.', 'Ajoute la distance et le temps.');

/** Only ticked sets are saved, unless `force` (save every filled set as done). Null when nothing to save. */
export function gymSession(
  d: GymDraft,
  force: boolean,
  orig: Session | null = null,
  now: Date = new Date(),
): Session | null {
  const ex: ExRec[] = [],
    /** Notes of exercises with no set to save: they go in the session's notes, so they aren't lost. */
    loose: string[] = [];
  for (const e of d.ex) {
    const sets = e.sets
        .filter((s) => s.done || force)
        .map((s) => {
          const kg = num(s.kg !== '' ? s.kg : s.hk),
            v = num(s.v !== '' ? s.v : s.hv);
          if (!(v > 0)) return null;
          const o: SetRec = {};
          if (kg > 0) o.kg = r1(kg);
          o[e.unit] = v;
          return o;
        })
        .filter((s): s is SetRec => !!s),
      note = notesOf(e.notes);
    if (sets.length) ex.push({ name: e.name, unit: e.unit, sets, ...(e.rpe ? { rpe: e.rpe } : {}), ...(note ? { notes: note } : {}) });
    else if (note) loose.push(e.name + ': ' + note);
  }
  if (!ex.length) return null;
  return withExtras(
    {
      v: 1,
      id: d.id,
      kind: d.kind,
      tpl: d.tpl,
      date: d.date || today(),
      min: Math.round(num(d.min)) || null,
      rpe: d.rpe || null,
      notes: [notesOf(d.notes), ...loose].filter(Boolean).join('\n'),
      ex,
      savedAt: now.toISOString(),
    },
    orig,
  );
}

/** A run session, or the message to show when something is missing. */
export function runSession(
  c: Coach,
  d: RunDraft,
  orig: Session | null = null,
  now: Date = new Date(),
): Session | string {
  const iv = d.type === 'Intervals',
    sec = Math.round((num(d.mm) || 0) * 60 + (num(d.ss) || 0)),
    run: RunRec = { type: d.type, km: 0, sec };
  if (iv) {
    const reps = Math.round(num(d.reps)),
      m = num(d.rm);
    if (!(reps > 0 && m > 0 && sec > 0)) return needIntervals();
    run.reps = reps;
    run.km = Math.round(m) / 1000;
  } else {
    const km = num(d.km);
    if (!(km > 0 && sec > 0)) return needRun();
    run.km = Math.round(km * 100) / 100;
  }
  if (!(run.km > 0)) return iv ? needIntervals() : needRun();
  const hr = Math.round(num(d.hr));
  if (hr > 0) run.hr = hr;
  return withExtras(
    {
      v: 1,
      id: d.id,
      kind: 'run',
      tpl: 'Run',
      date: d.date || today(),
      min: Math.round(num(d.min)) || runMinDefault(c, d),
      rpe: d.rpe || null,
      notes: notesOf(d.notes),
      run,
      savedAt: now.toISOString(),
    },
    orig,
  );
}

/** Boxing or another sport from the quick sheet. */
export function quickSession(q: QuickDraft, now: Date = new Date()): Session {
  return withExtras(
    {
      v: 1,
      id: q.id,
      kind: q.kind,
      tpl: q.tpl,
      date: q.date || today(),
      min: Math.round(num(q.min)) || null,
      rpe: q.rpe || null,
      notes: notesOf(q.notes),
      savedAt: now.toISOString(),
    },
    q.orig,
  );
}

/** The one-tap "Boxing 20 min" log. */
export function boxingSession(id: string, date: string, now: Date = new Date()): Session {
  return { v: 1, id, kind: 'box', tpl: 'Boxing', date, min: 20, rpe: null, notes: '', savedAt: now.toISOString() };
}
