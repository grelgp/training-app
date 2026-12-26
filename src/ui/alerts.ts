// Timer alerts: beeps (Web Audio), vibration, and keeping the screen on while a timer runs.
// Phones only let a page play sound and vibrate after the user has tapped it; until then these
// do nothing.

import { gainOf } from '../core/timer';
import type { Cue, CueKind, Tone } from '../core/timer';
import type { TimerPrefs } from './state';

/** [Hz, start s, length s] for each cue. */
const NOTES: Record<CueKind, [number, number, number][]> = {
  tick: [[880, 0, 0.12]],
  go: [[1320, 0, 0.45]],
  switch: [
    [1320, 0, 0.18],
    [1320, 0.28, 0.18],
  ],
  end: [
    [1320, 0, 0.18],
    [1320, 0.28, 0.18],
    [1760, 0.56, 0.5],
  ],
  goal: [
    [1320, 0, 0.18],
    [1760, 0.28, 0.35],
  ],
};

/** The wave of each tone, and its pitch next to NOTES. A square wave cuts through music. */
const WAVES: Record<Tone, [OscillatorType, number]> = { soft: ['triangle', 0.5], classic: ['sine', 1], sharp: ['square', 1] };

/** Vibration patterns, ms. */
const BUZZ: Partial<Record<CueKind, number[]>> = { switch: [250], end: [300, 120, 300], goal: [200, 100, 200] };

/** The beeps of a cue handed to the audio clock. */
interface Queued {
  cue: Cue;
  /** When it starts, on the audio clock (s). */
  at: number;
  notes: OscillatorNode[];
}

type Sound = Pick<TimerPrefs, 'volume' | 'tone' | 'bg'>;

let ac: AudioContext | null = null;
/** The notes last played at once, which the next ones cut short. */
let playing: OscillatorNode[] = [];
/** The running timer's beeps still to come. */
let queue: Queued[] = [];
/** The volume and tone they were queued with. */
let queuedAs = '';
/** A timer has beeps to come: the audio must not be suspended. */
let busy = false;
/** When the phone was last asked to start the audio (ms). */
let asked = 0;
let idleT: ReturnType<typeof setTimeout> | undefined;

/** How far (s) a queued beep may be from the timer before it is queued again: the audio was interrupted. */
const DRIFT = 0.2;

/**
 * iPhones silence a page in the background unless it asks for a "playback" audio session, which
 * stops other apps' music. Others have no such setting. Best set before the context exists, so a
 * change starts a new one.
 */
function claimSession(bg: boolean): void {
  const s = navigator.audioSession,
    type = bg ? 'playback' : 'auto';
  if (!s || s.type === type) return;
  dropQueue(Date.now());
  void ac?.close().catch(() => undefined);
  ac = null;
  s.type = type;
}

function audio(bg: boolean): AudioContext | null {
  try {
    claimSession(bg);
    ac ??= new AudioContext();
  } catch {
    return null;
  }
  return ac;
}

/** An open audio context keeps the phone's audio running: suspend it once quiet. */
function idleLater(): void {
  clearTimeout(idleT);
  if (!busy) idleT = setTimeout(() => void ac?.suspend().catch(() => undefined), 3000);
}

/** Start a cue's notes at `t0` on the audio clock. */
function sound(c: AudioContext, k: CueKind, t0: number, { volume, tone }: Sound): OscillatorNode[] {
  const peak = gainOf(volume),
    [wave, pitch] = WAVES[tone];
  return NOTES[k].map(([hz, at, len]) => {
    const o = c.createOscillator(),
      g = c.createGain(),
      a = t0 + at,
      b = a + len;
    o.type = wave;
    o.frequency.value = hz * pitch;
    g.gain.setValueAtTime(0.0001, a);
    g.gain.exponentialRampToValueAtTime(peak, a + 0.01);
    g.gain.setValueAtTime(peak, b - 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, b);
    o.connect(g).connect(c.destination);
    o.start(a);
    o.stop(b + 0.02);
    return o;
  });
}

/** Play a cue's beeps now, without the vibration: for Start now, and to try the sound in Settings. */
export function beep(k: CueKind, s: Sound): void {
  const c = audio(s.bg);
  if (!c) return;
  const play = (): void => {
    for (const o of playing) o.stop();
    playing = sound(c, k, c.currentTime + 0.03, s);
    idleLater();
  };
  if (c.state === 'running') play();
  else c.resume().then(play, () => undefined);
}

/** Forget the beeps to come. One that is due rings out: the two clocks are never exactly together. */
function dropQueue(now: number): void {
  const t = ac?.currentTime ?? 0;
  for (const q of queue)
    if (q.at > t + (q.cue[0] > now ? 0 : DRIFT))
      for (const o of q.notes) {
        o.stop();
        o.disconnect();
      }
  queue = [];
}

/**
 * Hand all the beeps of the running timer to the audio clock ahead of time, so that they sound on
 * time with the screen off or another app in front, when the page's own clock is slowed down or
 * stopped. Call it with the timer's cues (none to stop) on each change and each tick: it only
 * queues again when the cues or the sound changed, or when the audio was interrupted. The first
 * call must come from a tap, or the phone won't start the audio.
 */
export function queueBeeps(cues: readonly Cue[], s: Sound, now: number = Date.now()): void {
  const next = cues.filter((q) => q[0] > now);
  if (!next.length) {
    dropQueue(now);
    if (busy) {
      busy = false;
      idleLater();
    }
    return;
  }
  const c = audio(s.bg);
  if (!c) return;
  busy = true;
  clearTimeout(idleT);
  if (c.state !== 'running') {
    // Not started yet, or interrupted (a call): what was queued would come late. The next tick queues it all again.
    dropQueue(now);
    if (Math.abs(now - asked) >= 1000 && navigator.userActivation?.hasBeenActive !== false) {
      asked = now;
      void c.resume().catch(() => undefined);
    }
    return;
  }
  const t = c.currentTime,
    at = (q: Cue): number => t + (q[0] - now) / 1000,
    as = s.tone + s.volume,
    left = queue.filter((q) => q.cue[0] > now);
  if (
    as === queuedAs &&
    left.length === next.length &&
    left.every((q, n) => {
      const x = next[n] as Cue;
      return q.cue[0] === x[0] && q.cue[1] === x[1] && Math.abs(q.at - at(x)) < DRIFT;
    })
  )
    return;
  dropQueue(now);
  queuedAs = as;
  queue = next.map((q) => ({ cue: q, at: at(q), notes: sound(c, q[1], at(q), s) }));
}

/** Vibrate for switches, ends and goals. Phones only do it while the app is on screen. */
export function buzz(k: CueKind): void {
  const v = BUZZ[k];
  if (v)
    try {
      navigator.vibrate?.(v);
    } catch {
      /* no vibration on this device */
    }
}

let lock: WakeLockSentinel | null = null;
let want = false;
let asking = false;

/**
 * Keep the screen on while a timer runs, so it can be seen and heard. The phone drops the lock
 * when the app is hidden: call this again when it is visible.
 */
export function keepAwake(on: boolean): void {
  want = on;
  if (!on) {
    const l = lock;
    lock = null;
    void l?.release().catch(() => undefined);
    return;
  }
  if (lock || asking || document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
  asking = true;
  navigator.wakeLock.request('screen').then(
    (l) => {
      asking = false;
      if (!want) {
        void l.release().catch(() => undefined);
        return;
      }
      lock = l;
      l.addEventListener('release', () => {
        if (lock === l) lock = null;
      });
    },
    () => {
      asking = false;
    },
  );
}
