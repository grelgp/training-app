// Timer alerts: beeps (Web Audio), vibration, and keeping the screen on while a timer runs.
// Phones only let a page play sound and vibrate after the user has tapped it; until then these
// do nothing.

import { gainOf } from '../core/timer';
import type { CueKind, Tone } from '../core/timer';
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

let ac: AudioContext | null = null;
/** The last cue's notes, which the next cue cuts short. */
let playing: OscillatorNode[] = [];
let idleT: ReturnType<typeof setTimeout> | undefined;

function audio(): AudioContext | null {
  try {
    ac ??= new AudioContext();
  } catch {
    return null;
  }
  return ac;
}

/** An open audio context keeps the phone's audio running: suspend it once quiet. */
function idleLater(c: AudioContext, ms: number): void {
  clearTimeout(idleT);
  idleT = setTimeout(() => void c.suspend().catch(() => undefined), ms);
}

/** Call from a tap that starts a timer, so the first beep is allowed to play. */
export function primeAudio(): void {
  const c = audio();
  if (!c) return;
  if (c.state !== 'running') void c.resume().catch(() => undefined);
  idleLater(c, 3000);
}

/** Play a cue's beeps, without the vibration: for the timers, and to try the sound in Settings. */
export function beep(k: CueKind, { volume, tone }: Pick<TimerPrefs, 'volume' | 'tone'>): void {
  const c = audio();
  if (!c) return;
  const peak = gainOf(volume),
    [wave, pitch] = WAVES[tone];
  const play = (): void => {
    const t0 = c.currentTime + 0.03;
    for (const o of playing) o.stop();
    playing = [];
    for (const [hz, at, len] of NOTES[k]) {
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
      playing.push(o);
    }
    idleLater(c, 3000);
  };
  if (c.state === 'running') play();
  else c.resume().then(play, () => undefined);
}

/** Play a cue: beeps if the sound is on, and a vibration for switches, ends and goals. */
export function cue(k: CueKind, p: TimerPrefs): void {
  const v = BUZZ[k];
  if (v)
    try {
      navigator.vibrate?.(v);
    } catch {
      /* no vibration on this device */
    }
  if (p.sound) beep(k, p);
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
