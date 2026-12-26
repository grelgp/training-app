import { EMPTY_COACH } from '../core/coach';
import { READY, READY_CHOICES, TONES, VOLUME, volumeOf } from '../core/timer';
import type { Tone } from '../core/timer';
import type { Ctx, Draft, QuickDraft } from '../core/draft';
import type { Coach, Session } from '../core/types';
import type { Store } from '../data/store';
import type { SyncEngine } from '../data/sync';

export type MainView = 'today' | 'log' | 'stats' | 'set';

/** The exercise picker, while it is open. */
export interface Pick {
  /** What is typed in the search. */
  q: string;
  /** The group shown when the search is empty. */
  grp: string;
  /** Names picked, in the order tapped. */
  sel: string[];
  /** New names created in the picker. */
  made: string[];
}
export type View = MainView | 'edit' | 'run';

export const st = {
  view: 'today' as View,
  /** Where a workout screen was opened from, to go back there. */
  prevView: 'today' as MainView,
  /** All sessions, newest first (GitHub copies overlaid with the outbox). */
  S: [] as Session[],
  coach: EMPTY_COACH as Coach,
  hasCoach: false,
  draft: null as Draft | null,
  qd: null as QuickDraft | null,
  pk: null as Pick | null,
  pending: null as (() => void) | null,
  logLimit: 60,
  updateReady: false,
  /** "Import from Garmin": running, its last message (bad = an error) and a link to the run. */
  importing: false,
  importMsg: '',
  importBad: false,
  importUrl: '',
};

export const svc = {
  store: null as unknown as Store,
  sync: null as unknown as SyncEngine,
};

export const ctx = (): Ctx => ({ coach: st.coach, S: st.S, draftId: st.draft?.id ?? null });

/** Timer settings, kept on this phone. */
export interface TimerPrefs {
  /** Start a rest timer when a set is ticked. */
  rest: boolean;
  /** Beep, not only vibrate. */
  sound: boolean;
  /** Volume of the beeps, 10 to 100 %. */
  volume: number;
  /** Which beeps. */
  tone: Tone;
  /** iPhone: keep beeping in the background, which stops other apps' music. */
  bg: boolean;
  /** Get-ready seconds before a hold. */
  ready: number;
}

export function prefs(): TimerPrefs {
  const p: TimerPrefs = { rest: true, sound: true, volume: VOLUME, tone: 'classic', bg: false, ready: READY, ...svc.store.get<Partial<TimerPrefs>>('timers') };
  if (!READY_CHOICES.includes(p.ready)) p.ready = READY;
  if (!TONES.includes(p.tone)) p.tone = 'classic';
  p.volume = volumeOf(p.volume);
  return p;
}

export const isMain = (v: View): v is MainView => v !== 'edit' && v !== 'run';
