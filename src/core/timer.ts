// Workout timers: the rest countdown that starts when a set is ticked, and the hold timer for
// timed sets (unit sec). Plain data and pure functions: main.ts runs the clock, the sounds and the
// painting. Times are ms timestamps; lengths are seconds.

import { blockOf, counts, isSuperset, roundDone, roundOf, tick, tickRound } from './draft';
import type { DEx, GymDraft } from './draft';
import { num } from './util';

/** Get-ready seconds before a hold, unless set otherwise in Settings. */
export const READY = 5;
export const READY_CHOICES = [3, 5, 10, 15];
/** The beeps to choose from, softest first. */
export const TONES = ['soft', 'classic', 'sharp'] as const;
export type Tone = (typeof TONES)[number];
/** Volume of the beeps, %, on top of the phone's own. The default is as loud as before there was a choice. */
export const VOLUME = 70;
export const VOLUME_STEP = 10;
/** Seconds to switch sides in the middle of a per-side hold. */
export const SWITCH = 5;
/** Rest after a set when the template gives none (an exercise added during the workout, Free). */
export const DEFAULT_REST = 90;
/** Step of the − and + buttons, and the shortest rest they leave. */
export const REST_STEP = 15;
/** A rest that has been over this long goes away by itself. */
export const REST_LINGER = 300;

/** The rest after a ticked set, kept in the draft so it survives closing the app. */
export interface Rest {
  /** The set that started it. */
  i: number;
  j: number;
  name: string;
  from: number;
  end: number;
}

/** A hold timer for one set. Lives only in memory: a hold lasts seconds. */
export interface Hold {
  i: number;
  j: number;
  name: string;
  /** 'down' counts down from `goal` and stops there. 'up' is a stopwatch for max holds, with `goal` as the time to beat. */
  mode: 'down' | 'up';
  /** Seconds; 0 for none. */
  goal: number;
  /** 2 for a per-side hold ("30/side"): the countdown runs once per side, with SWITCH seconds to switch. */
  sides: 1 | 2;
  /** Get-ready seconds. */
  ready: number;
  /** When the get-ready countdown started. */
  t0: number;
}

export type HoldPhase = 'ready' | 'hold' | 'switch' | 'done';

export interface HoldState {
  phase: HoldPhase;
  side: 1 | 2;
  /** Seconds left in this phase; for a stopwatch, to the goal (negative past it). */
  left: number;
  /** Seconds held so far on this side. */
  held: number;
}

/**
 * tick: one of the last three seconds. go: hold now. switch: change sides. end: the rest or the
 * hold is over. goal: a stopwatch hold reached the time to beat.
 */
export type CueKind = 'tick' | 'go' | 'switch' | 'end' | 'goal';
export type Cue = [at: number, kind: CueKind];

// Rest text

type Dur = { v: number; u: '' | 'm' | 's' };

/** A time at `lastIndex`: 1:30 | 1'30" | 1 min 30 | 2' | 2 min | 90" | 90 s | a bare number. */
const DUR =
  /(\d+):([0-5]\d)(?!\d)|(\d+(?:[.,]\d+)?)\s*(?:(minutes?|mins?|mn|m|')(?![a-z])(?:\s*(\d{1,2})\s*(?:seconds?|secs?|s|")?(?![a-z]))?|(seconds?|secs?|s|")(?![a-z]))?/iy;
const SEP = /\s*(?:[-–—]|to\b)\s*/iy;

function readDur(s: string, at: number): { d: Dur; end: number } | null {
  DUR.lastIndex = at;
  const m = DUR.exec(s);
  if (!m) return null;
  const end = at + m[0].length;
  if (m[1] !== undefined) return { d: { v: Number(m[1]) * 60 + Number(m[2]), u: 's' }, end };
  const n = num(m[3]);
  if (m[4] !== undefined) return { d: m[5] !== undefined ? { v: n * 60 + Number(m[5]), u: 's' } : { v: n, u: 'm' }, end };
  if (m[6] !== undefined) return { d: { v: n, u: 's' }, end };
  // A bare number only counts when no word follows it: "90" and "2–3'", not "3 sets".
  return /^\s*(?:$|to\b|[^\sa-z])/i.test(s.slice(end)) ? { d: { v: n, u: '' }, end } : null;
}

/**
 * The rest in a template's rest text, in seconds: 2' → 120, 2–3' → 120 to 180, 90" or 90'' → 90,
 * 1'30" or 1:30 → 90, also "2 min" and "90 s". Only a time at the start counts, so
 * "2' · 85% of Gym A" is 2'. Null for text without one ("superset with Dip").
 */
export function parseRest(text: string): { lo: number; hi: number } | null {
  const s = text.trim().replace(/[‘’′`´]/g, "'").replace(/[“”″]/g, '"').replace(/''/g, '"');
  const a = readDur(s, 0);
  if (!a) return null;
  SEP.lastIndex = a.end;
  const b = SEP.exec(s) ? readDur(s, SEP.lastIndex) : null;
  // A bare first number takes the unit of the second (2–3' is 2' to 3'); alone, under 10 is minutes.
  const u = a.d.u || b?.d.u || (a.d.v < 10 ? 'm' : 's');
  const sec = (d: Dur, x: string): number => Math.round(x === 'm' ? d.v * 60 : d.v);
  const x = sec(a.d, u),
    y = b ? sec(b.d, b.d.u || u) : x,
    lo = Math.min(x, y),
    hi = Math.max(x, y);
  return lo >= 5 && hi <= 3600 ? { lo, hi } : null;
}

// Rest

/**
 * Seconds of rest after a set of this exercise on its own: the length set with − and + during this
 * workout, else the low end of the template's rest, else DEFAULT_REST when the template gives none
 * (or says "superset", with its partner gone). Null when the rest is other text without a time
 * ("other side straight away").
 */
export function restFor(e: DEx): number | null {
  if (e.restSec && e.restSec > 0) return e.restSec;
  const t = (e.rest || '').trim();
  return (t && parseRest(t)?.lo) || (!t || isSuperset(t) ? DEFAULT_REST : null);
}

/**
 * The exercise whose rest follows each round of a superset: the last one with a length set with −
 * and +, else the last one with a time in the template, else the last one.
 */
export function restOwner(d: GymDraft, b: number[]): DEx {
  const es = b.map((k) => d.ex[k] as DEx).reverse();
  return es.find((e) => e.restSec) ?? es.find((e) => parseRest(e.rest)) ?? (es[0] as DEx);
}

/**
 * Start the rest after set j of exercise i, ticked at `now`; in a superset, once round j is done.
 * Clears the last one instead when there is no rest time, when every set is done, or when editing
 * a saved session.
 */
export function startRest(d: GymDraft, i: number, j: number, now: number): Rest | null {
  const b = blockOf(d, i),
    k = b[b.length - 1] as number,
    e = d.ex[k],
    sec = !e || d.editing || (b.length > 1 && !roundDone(d, i, j)) ? null : restFor(restOwner(d, b)),
    [n, t] = counts(d);
  d.rest = e && sec && n < t ? { i: k, j, name: e.name, from: now, end: now + sec * 1000 } : null;
  return d.rest;
}

/** What a rest follows, for its label: the exercise, or the superset's exercises. */
export function restName(d: GymDraft, r: Rest): string {
  const i = restIndex(d, r);
  return i < 0 ? r.name : blockOf(d, i).map((k) => d.ex[k]?.name).join(' + ');
}

/** Index of the exercise a rest belongs to, even if one above it was removed since; -1 if gone. */
export const restIndex = (d: GymDraft, r: Rest): number =>
  d.ex[r.i]?.name === r.name ? r.i : d.ex.findIndex((x) => x.name === r.name);

/** − or + on the running rest. The new length is kept for the next sets of the same exercise. */
export function adjustRest(d: GymDraft, delta: number, now: number): void {
  const r = d.rest;
  if (!r || now >= r.end) return;
  r.end = Math.max(now, r.end + delta * 1000);
  const i = restIndex(d, r),
    e = i < 0 ? null : restOwner(d, blockOf(d, i));
  if (e) e.restSec = Math.max(REST_STEP, Math.round((r.end - r.from) / 1000));
}

/** Unticking the set (or the superset round) that started the rest cancels it. */
export function untickRest(d: GymDraft, i: number, j: number): void {
  const r = d.rest;
  if (r && r.j === j && blockOf(d, i).some((k) => d.ex[k]?.name === r.name)) d.rest = null;
}

export interface RestState {
  /** Seconds to go; negative once over. */
  left: number;
  over: boolean;
  /** 0 to 1. */
  frac: number;
}

export function restAt(r: Rest, now: number): RestState {
  const len = Math.max(1, r.end - r.from);
  return { left: (r.end - now) / 1000, over: now >= r.end, frac: Math.min(1, Math.max(0, (now - r.from) / len)) };
}

/** Short beeps on the last three seconds, then the end. */
export function restCues(r: Rest): Cue[] {
  const c: Cue[] = [];
  for (const k of [3, 2, 1]) if (r.end - k * 1000 > r.from) c.push([r.end - k * 1000, 'tick']);
  c.push([r.end, 'end']);
  return c;
}

/** A stored or typed volume as a step of the slider; the default when it isn't a number. */
export function volumeOf(v: unknown): number {
  const n = typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) ? Math.min(100, Math.max(VOLUME_STEP, Math.round(n / VOLUME_STEP) * VOLUME_STEP)) : VOLUME;
}

/** The peak gain for a volume: squared, since ears hear loudness on a curve. */
export const gainOf = (volume: number): number => (volume / 100) ** 2;

// Holds

/** "30/side", "8 per leg", and in French "30/côté", "8 par jambe". */
const PER_SIDE =
  /\/\s*(?:side|leg|arm|hand|côté|jambe|bras|main)|\b(?:each|per)\s+(?:side|leg|arm|hand)|\b(?:par|chaque)\s+(?:côté|jambe|bras|main)/i;

/**
 * The hold timer for set j: a countdown from the set's time, typed or hinted, run once per side
 * for a per-side target ("20–30/side"). A stopwatch for max holds and sets without a time.
 */
export function newHold(e: DEx, i: number, j: number, now: number, ready: number = READY): Hold {
  const s = e.sets[j],
    v = s ? (num(s.v) > 0 ? num(s.v) : num(s.hv)) : NaN,
    goal = v > 0 ? Math.round(v) : 0,
    up = !goal || /\bmax\b/i.test(e.target);
  return { i, j, name: e.name, mode: up ? 'up' : 'down', goal, sides: !up && PER_SIDE.test(e.target) ? 2 : 1, ready, t0: now };
}

export function holdAt(h: Hold, now: number): HoldState {
  const t = (now - h.t0) / 1000,
    g = h.goal,
    r = h.ready;
  if (t < r) return { phase: 'ready', side: 1, left: r - t, held: 0 };
  if (h.mode === 'up') return { phase: 'hold', side: 1, left: g - (t - r), held: t - r };
  if (t < r + g) return { phase: 'hold', side: 1, left: r + g - t, held: t - r };
  if (h.sides === 1) return { phase: 'done', side: 1, left: 0, held: g };
  const s2 = r + g + SWITCH;
  if (t < s2) return { phase: 'switch', side: 2, left: s2 - t, held: 0 };
  if (t < s2 + g) return { phase: 'hold', side: 2, left: s2 + g - t, held: t - s2 };
  return { phase: 'done', side: 2, left: 0, held: g };
}

/** When a countdown hold is over. */
export const holdEnd = (h: Hold): number => h.t0 + 1000 * (h.ready + h.goal + (h.sides === 2 ? SWITCH + h.goal : 0));

/** "Start now": skip what is left of the get-ready or switch countdown. */
export function skipReady(h: Hold, now: number): void {
  const s = holdAt(h, now);
  if (s.phase === 'ready' || s.phase === 'switch') h.t0 -= Math.ceil(s.left * 1000);
}

/** Seconds to record when stopped by hand: the time held, the weaker side's for per-side holds. 0 before the hold began. */
export function heldSec(h: Hold, now: number): number {
  const s = holdAt(h, now);
  if (s.phase === 'ready') return 0;
  if (s.phase === 'done' || s.phase === 'switch') return h.goal;
  return Math.floor(h.mode === 'down' ? Math.min(h.goal, s.held) : s.held);
}

export function holdCues(h: Hold): Cue[] {
  const c: Cue[] = [];
  const at = (sec: number, k: CueKind): void => void c.push([h.t0 + sec * 1000, k]);
  /** 3, 2, 1 (those after `from`) and go. */
  const countIn = (from: number, go: number): void => {
    for (const k of [3, 2, 1]) if (go - k > from) at(go - k, 'tick');
    at(go, 'go');
  };
  countIn(0, h.ready);
  if (h.mode === 'up') {
    if (h.goal) at(h.ready + h.goal, 'goal');
    return c;
  }
  let start = h.ready;
  for (let side = 1; side <= h.sides; side++) {
    const end = start + h.goal;
    for (const k of [3, 2, 1]) if (end - k > start) at(end - k, 'tick');
    if (side < h.sides) {
      at(end, 'switch');
      countIn(end, end + SWITCH);
      start = end + SWITCH;
    } else at(end, 'end');
  }
  return c;
}

/**
 * All the beeps to come with nothing tapped: the hold's, then those of the rest it starts when it
 * ends by itself (when `rest`), or the running rest's.
 */
export function timerCues(d: GymDraft | null, h: Hold | null, rest: boolean): Cue[] {
  if (!h) return d?.rest ? restCues(d.rest) : [];
  const c = holdCues(h);
  if (h.mode === 'up' || !rest || !d) return c;
  const after = structuredClone(d);
  after.rest = null;
  recordHold(after, h, h.goal, holdEnd(h), true);
  return after.rest ? [...c, ...restCues(after.rest)] : c;
}

/** The cue to vibrate for now: the latest one since the last check, unless over 1.5 s old (the phone slept). */
export function dueCue(cues: readonly Cue[], prev: number, now: number): CueKind | null {
  let best: Cue | null = null;
  for (const c of cues) if (c[0] > prev && c[0] <= now && (!best || c[0] >= best[0])) best = c;
  return best && now - best[0] <= 1500 ? best[1] : null;
}

/**
 * Write `sec` in the hold's set and tick it as of `at`, then start the rest from `at` (when
 * `rest`). A hold that ends a superset's round ticks the whole round. False if the set is gone or
 * nothing was held.
 */
export function recordHold(d: GymDraft, h: Hold, sec: number, at: number, rest: boolean): boolean {
  const e = d.ex[h.i],
    s = e?.sets[h.j];
  if (!e || !s || e.name !== h.name || !(sec >= 1)) return false;
  s.v = String(sec);
  tick(d, h.i, h.j, true, at);
  if (roundOf(d, h.i, h.j).at(-1) === h.i && !roundDone(d, h.i, h.j)) tickRound(d, h.i, h.j, at);
  if (rest) startRest(d, h.i, h.j, at);
  return true;
}
