import { isObj, toNum, toStr } from './util';
import { KINDS, UNITS } from './types';
import type { ExRec, Kind, RunRec, Session, SetRec, Unit } from './types';

const KNOWN = ['v', 'id', 'kind', 'tpl', 'date', 'min', 'rpe', 'notes', 'ex', 'run', 'savedAt'];
const EX_KEYS = ['name', 'unit', 'sets', 'rpe', 'notes'];
const SET_KEYS = ['kg', 'reps', 'sec', 'm'];
const RUN_KEYS = ['type', 'reps', 'km', 'sec', 'hr'];

function ordered(o: Record<string, unknown>, keys: string[]): [string, unknown][] {
  const out: [string, unknown][] = [];
  for (const k of keys) if (o[k] !== undefined) out.push([k, o[k]]);
  for (const k of Object.keys(o)) if (!keys.includes(k) && o[k] !== undefined) out.push([k, o[k]]);
  return out;
}

/** One-line JSON with spaces inside braces: `{ "kg": 60, "reps": 5 }`, `[{ … }, { … }]`. */
function inline(v: unknown, keys: string[] = []): string {
  if (Array.isArray(v)) return '[' + v.map((x) => inline(x)).join(', ') + ']';
  if (isObj(v)) {
    const e = ordered(v, keys);
    return e.length ? '{ ' + e.map(([k, x]) => JSON.stringify(k) + ': ' + inline(x)).join(', ') + ' }' : '{}';
  }
  return JSON.stringify(v ?? null);
}

const exText = (e: ExRec): string =>
  '{ ' +
  ordered(e as unknown as Record<string, unknown>, EX_KEYS)
    .map(
      ([k, v]) =>
        JSON.stringify(k) +
        ': ' +
        (k === 'sets' && Array.isArray(v) ? '[' + v.map((x) => inline(x, SET_KEYS)).join(', ') + ']' : inline(v)),
    )
    .join(', ') +
  ' }';

/**
 * The exact file layout of the training-data repo: top-level keys one per line in schema order
 * (unknown keys before savedAt), one exercise per line, the run on one line, final newline.
 */
export function serializeSession(s: Session): string {
  const keys = [
    ...KNOWN.slice(0, -1).filter((k) => s[k] !== undefined),
    ...Object.keys(s).filter((k) => !KNOWN.includes(k) && s[k] !== undefined),
    ...(s.savedAt !== undefined ? ['savedAt'] : []),
  ];
  const lines = keys.map((k) => {
    const v = s[k];
    let t: string;
    if (k === 'ex' && Array.isArray(v))
      t = v.length ? '[\n' + v.map((e) => '    ' + exText(e as ExRec)).join(',\n') + '\n  ]' : '[]';
    else if (k === 'run') t = inline(v, RUN_KEYS);
    else t = inline(v);
    return '  ' + JSON.stringify(k) + ': ' + t;
  });
  return '{\n' + lines.join(',\n') + '\n}\n';
}

/** Where a new session is written. An existing file never moves (README: never rename). */
export const sessionPath = (s: Pick<Session, 'date' | 'id'>): string =>
  `sessions/${s.date.slice(0, 4)}/${s.date}_${s.id}.json`;

/** Id from a file name `YYYY-MM-DD_<id>.json`. */
export const idFromPath = (path: string): string | undefined => /_([^/_]+)\.json$/.exec(path)?.[1];

/** The session's name in commit messages: always in English, whatever the app's language. */
export function sessionLabel(s: Session): string {
  if (s.kind === 'run') return (s.run?.type || 'Easy') + ' run';
  if (s.kind === 'box') return 'Boxing';
  return s.tpl === 'Free' ? 'Free workout' : s.tpl || 'Session';
}

/** Short commit messages: "Log Gym A 2026-12-15", "Update Easy run 2026-12-16", "Delete Boxing 2026-12-16". */
export const commitMessage = (verb: 'Log' | 'Update' | 'Delete', s: Session): string =>
  `${verb} ${sessionLabel(s)} ${s.date}`;

// Reading files from the repo (they may have been edited by hand)

function normSet(x: unknown): SetRec | null {
  if (!isObj(x)) return null;
  const o: SetRec = {};
  for (const k of SET_KEYS as (keyof SetRec)[]) {
    const n = toNum(x[k]);
    if (n !== undefined) o[k] = n;
  }
  return o;
}

function normEx(x: unknown): ExRec | null {
  if (!isObj(x) || typeof x.name !== 'string' || !x.name) return null;
  const e: ExRec = {
      name: x.name,
      unit: UNITS.includes(x.unit as Unit) ? (x.unit as Unit) : 'reps',
      sets: Array.isArray(x.sets) ? x.sets.map(normSet).filter((s): s is SetRec => !!s) : [],
    },
    rpe = toNum(x.rpe),
    notes = toStr(x.notes);
  if (rpe !== undefined && rpe > 0) e.rpe = rpe;
  if (notes.trim()) e.notes = notes;
  return e;
}

function normRun(x: Record<string, unknown>): RunRec {
  const r: RunRec = { type: toStr(x.type, 'Other') || 'Other', km: toNum(x.km) ?? 0, sec: toNum(x.sec) ?? 0 };
  const reps = toNum(x.reps),
    hr = toNum(x.hr);
  if (reps !== undefined) r.reps = reps;
  if (hr !== undefined) r.hr = hr;
  return r;
}

const DEFAULT_TPL: Record<Kind, string> = { gym: 'Free', cal: 'Free', run: 'Run', box: 'Boxing', oth: 'Other' };

/** A session file as the app can use it, or null if it isn't one (no valid kind or date). */
export function normalizeSession(raw: unknown, fallbackId?: string): Session | null {
  if (!isObj(raw)) return null;
  const kind = KINDS.includes(raw.kind as Kind) ? (raw.kind as Kind) : null;
  const date = typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : null;
  const id = typeof raw.id === 'string' && raw.id ? raw.id : fallbackId;
  if (!kind || !date || !id) return null;
  const s: Session = {
    ...raw,
    v: toNum(raw.v) ?? 1,
    id,
    kind,
    tpl: toStr(raw.tpl, DEFAULT_TPL[kind]) || DEFAULT_TPL[kind],
    date,
    min: toNum(raw.min) ?? null,
    rpe: toNum(raw.rpe) ?? null,
    notes: toStr(raw.notes),
    savedAt: toStr(raw.savedAt),
  };
  if (Array.isArray(raw.ex)) s.ex = raw.ex.map(normEx).filter((e): e is ExRec => !!e);
  else delete s.ex;
  if (isObj(raw.run)) s.run = normRun(raw.run);
  else delete s.run;
  return s;
}

/** Newest first: by date, then by last save. */
export const sortSessions = (list: Session[]): Session[] =>
  list.sort((a, b) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : String(b.savedAt || '').localeCompare(String(a.savedAt || '')),
  );

/** Keep fields the app doesn't know from the version being edited. */
export function withExtras(s: Session, orig?: Session | null): Session {
  if (!orig) return s;
  const out: Session = { ...s };
  for (const k of Object.keys(orig)) if (!KNOWN.includes(k)) out[k] = orig[k];
  return out;
}
