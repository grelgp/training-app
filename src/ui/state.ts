import { EMPTY_COACH } from '../core/coach';
import type { Ctx, Draft, QuickDraft } from '../core/draft';
import type { Coach, Session } from '../core/types';
import type { Store } from '../data/store';
import type { SyncEngine } from '../data/sync';

export type MainView = 'today' | 'log' | 'stats' | 'set';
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

export const isMain = (v: View): v is MainView => v !== 'edit' && v !== 'run';
