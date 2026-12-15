import { kgS, pad } from './util';
import type { ExRec, Kind, RunRec, Session, SetRec, Unit } from './types';

/** Seconds as m:ss, or h:mm:ss from one hour. */
export const mmss = (x: number): string => {
  x = Math.round(x);
  const h = Math.floor(x / 3600),
    m = Math.floor((x % 3600) / 60),
    s = x % 60;
  return h ? h + ':' + pad(m) + ':' + pad(s) : m + ':' + pad(s);
};

/** Pace in seconds per km. */
export const paceSec = (sec: number, km: number): number => sec / km;

/** Epley estimated one-rep max, only for sets of 12 reps or fewer. */
export const e1rm = (kg: number, r: number): number => (kg > 0 && r > 0 && r <= 12 ? kg * (1 + r / 30) : 0);

export const fmtMin = (m: number): string => (m >= 60 ? Math.floor(m / 60) + ' h ' + pad(m % 60) : m + ' min');
export const restTxt = (r: string): string => (/^\d/.test(r) ? 'rest ' + r : r);
export const lab = (t: string): string => (t === 'Free' ? 'Free workout' : t);

export function fmtSet(x: SetRec, u: Unit, kind: Kind): string {
  const kg = x.kg !== undefined && x.kg > 0 ? kgS(x.kg) : '';
  if (u === 'sec') return (kg ? '+' + kg + ' kg ' : '') + (x.sec ?? '?') + ' s';
  if (u === 'm') return (kg ? kg + ' kg × ' : '') + (x.m ?? '?') + ' m';
  return (kg ? (kind === 'cal' ? '+' + kg : kg) : 'BW') + '×' + (x.reps ?? '?');
}

/** "60×5 ×3, 60×7": identical neighbouring sets are grouped. */
export function setsLine(e: ExRec, kind: Kind): string {
  const u = e.unit || 'reps',
    t = (e.sets || []).map((x) => fmtSet(x, u, kind)),
    out: string[] = [];
  for (let k = 0; k < t.length; ) {
    let n = 1;
    while (t[k + n] === t[k]) n++;
    out.push(n > 1 ? t[k] + ' ×' + n : (t[k] as string));
    k += n;
  }
  return out.join(', ');
}

export function topSet(e: ExRec, kind: Kind): string {
  const u = e.unit || 'reps';
  let b: SetRec | null = null;
  for (const x of e.sets || [])
    if (!b || (x.kg || 0) > (b.kg || 0) || ((x.kg || 0) === (b.kg || 0) && (x[u] || 0) > (b[u] || 0))) b = x;
  return b ? fmtSet(b, u, kind) : '';
}

export function runLine(r: RunRec | undefined): string {
  if (!r) return '';
  const p = r.km > 0 && r.sec > 0 ? mmss(r.sec / r.km) + ' /km' : '';
  const base =
    r.type === 'Intervals'
      ? `${r.reps || '?'} × ${Math.round((r.km || 0) * 1000)} m, avg ${mmss(r.sec || 0)}`
      : `${r.km} km in ${mmss(r.sec || 0)}`;
  return base + (p ? ' · ' + p : '') + (r.hr ? ' · HR ' + r.hr : '');
}

export const title = (s: Session): string =>
  s.kind === 'run' ? s.run?.type || 'Run' : s.kind === 'box' ? 'Boxing' : lab(s.tpl || 'Session');

export function summary(s: Session): string {
  if (s.kind === 'run') return runLine(s.run);
  if (s.ex && s.ex.length)
    return (
      s.ex
        .slice(0, 3)
        .map((e) => e.name + ' ' + topSet(e, s.kind))
        .join(' · ') + (s.ex.length > 3 ? ` · +${s.ex.length - 3} more` : '')
    );
  return [s.min ? s.min + ' min' : '', s.notes || ''].filter(Boolean).join(' · ');
}
