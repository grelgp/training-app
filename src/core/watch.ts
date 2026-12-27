// The `watch` record of an imported run (training-data README): the activity as the watch recorded
// it. It comes from a file, so every value is checked; what is missing or odd is left out.

import type { Session } from './types';

/** The whole run, or one work interval: distance, time, heart rate, steps per minute, climb. */
interface Measures {
  sec?: number;
  hr?: number;
  hrMax?: number;
  /** Steps per minute. */
  cad?: number;
  /** Metres climbed. */
  up?: number;
}

export interface Lap extends Measures {
  m: number;
  sec: number;
  /** Metres between the start and the end of the lap, negative downhill. */
  net?: number;
}

export interface Watch extends Measures {
  name: string;
  km?: number;
  /** Metres descended. */
  down?: number;
  laps: Lap[];
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const fin = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
const pos = (x: unknown): number | undefined => ((fin(x) ?? 0) > 0 ? (x as number) : undefined);
const min0 = (x: unknown): number | undefined => ((fin(x) ?? -1) >= 0 ? (x as number) : undefined);

const measures = (o: Record<string, unknown>): Measures => ({
  sec: pos(o.sec),
  hr: pos(o.hr),
  hrMax: pos(o.hrMax),
  cad: pos(o.cad),
  up: min0(o.up),
});

export function watchOf(s: Session | undefined): Watch | null {
  const w = s?.watch;
  if (!isObj(w)) return null;
  const laps = (Array.isArray(w.work) ? w.work : []).filter(isObj).flatMap((o): Lap[] => {
    const m = pos(o.m),
      x = measures(o);
    return m && x.sec ? [{ ...x, m, sec: x.sec, net: fin(o.net) }] : [];
  });
  return { ...measures(w), name: typeof w.name === 'string' ? w.name : '', km: pos(w.km), down: min0(w.down), laps };
}
