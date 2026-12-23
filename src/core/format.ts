import { dec, pl, tr } from './i18n';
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
export const restTxt = (r: string): string => (/^\d/.test(r) ? tr('rest ', 'repos ') + r : r);

/**
 * The app's own names as shown: the Free template, the tiles and plan items Run and Boxing, the
 * other sports. Saved sessions and coach.json keep the English names; any other name (a template
 * from coach.json) is shown as it is.
 */
export function lab(t: string): string {
  switch (t) {
    case 'Free':
      return tr('Free workout', 'Séance libre');
    case 'Run':
      return tr('Run', 'Course');
    case 'Boxing':
      return tr('Boxing', 'Boxe');
    case 'Other sport':
      return tr('Other sport', 'Autre sport');
    case 'MTB':
      return tr('MTB', 'VTT');
    case 'Other':
      return tr('Other', 'Autre');
    case 'Session':
      return tr('Session', 'Séance');
    default:
      return t;
  }
}

/** Common run types from coach.json in French (Intervals → Fractionné, 5 km test → Test 5 km); others as they are. */
export function runName(r: string): string {
  if (!r) return r;
  const fr: Record<string, string> = { Intervals: 'Fractionné', Easy: 'Footing', Tempo: 'Tempo', Trail: 'Trail', Long: 'Sortie longue', Other: 'Autre' };
  const test = /^(\d+(?:[.,]\d+)?) ?km test$/i.exec(r.trim());
  return tr(r, fr[r] ?? (test ? 'Test ' + dec(test[1] as string) + ' km' : r));
}

/** A planned or saved run of this type: "Easy run"; in French the type alone says it ("Footing"). */
export const runLabel = (r: string): string =>
  tr(r + ' run', r === 'Other' ? 'Autre course' : runName(r));

/** Session kinds, for the week counters and the Progress table. */
export function kindName(k: Kind): string {
  switch (k) {
    case 'run':
      return tr('Run', 'Course');
    case 'gym':
      return tr('Gym', 'Muscu');
    case 'cal':
      return tr('Cali', 'Cali');
    case 'box':
      return tr('Boxing', 'Boxe');
    default:
      return tr('Other', 'Autre');
  }
}

/** A set unit as shown on the unit button and in the value field: reps, sec, m (rép., s, m). */
export const unitName = (u: Unit): string => (u === 'reps' ? tr('reps', 'rép.') : u === 'sec' ? tr('sec', 's') : u);

/** Bodyweight, where a set has no weight. */
export const bw = (): string => tr('BW', 'PDC');

export function fmtSet(x: SetRec, u: Unit, kind: Kind): string {
  const kg = x.kg !== undefined && x.kg > 0 ? kgS(x.kg) : '';
  if (u === 'sec') return (kg ? '+' + kg + ' kg ' : '') + (x.sec ?? '?') + ' s';
  if (u === 'm') return (kg ? kg + ' kg × ' : '') + (x.m ?? '?') + ' m';
  return (kg ? (kind === 'cal' ? '+' + kg : kg) : bw()) + '×' + (x.reps ?? '?');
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

/**
 * An exercise's own effort and note: `effort 8,5 · « dos qui fatigue »`, or '' when it has none.
 * `before` goes in front of what there is.
 */
export function ratingLine(e: { rpe?: number | null; notes?: string }, before = ''): string {
  const note = (e.notes ?? '').replace(/\s+/g, ' ').trim(),
    t = [e.rpe ? 'effort ' + dec(e.rpe) : '', note ? tr('“', '« ') + note + tr('”', ' »') : ''].filter(Boolean).join(' · ');
  return t && before + t;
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
      ? `${r.reps || '?'} × ${Math.round((r.km || 0) * 1000)} m, ${tr('avg', 'moy.')} ${mmss(r.sec || 0)}`
      : `${dec(r.km)} km ${tr('in', 'en')} ${mmss(r.sec || 0)}`;
  return base + (p ? ' · ' + p : '') + (r.hr ? tr(' · HR ', ' · FC ') + r.hr : '');
}

export const title = (s: Session): string =>
  s.kind === 'run' ? runName(s.run?.type || '') || lab('Run') : s.kind === 'box' ? lab('Boxing') : lab(s.tpl || 'Session');

export function summary(s: Session): string {
  if (s.kind === 'run') return runLine(s.run);
  if (s.ex && s.ex.length)
    return (
      s.ex
        .slice(0, 3)
        .map((e) => e.name + ' ' + topSet(e, s.kind))
        .join(' · ') + (s.ex.length > 3 ? ` · +${s.ex.length - 3} ` + pl(s.ex.length - 3, 'more', 'more', 'autre', 'autres') : '')
    );
  return [s.min ? s.min + ' min' : '', s.notes || ''].filter(Boolean).join(' · ');
}
