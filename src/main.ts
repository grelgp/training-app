// App controller: boot, event handling and actions, ported from the prototype and wired to
// IndexedDB (Store) and GitHub sync (SyncEngine).

import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow/latin-700.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import './styles.css';
import { registerSW } from 'virtual:pwa-register';
import { EMPTY_COACH, normalizeCoach, planFor } from './core/coach';
import { today } from './core/dates';
import {
  addRound,
  blockOf,
  build,
  buildRun,
  counts,
  cycleUnit,
  draftFrom,
  mkEx,
  moveBlock,
  removeRound,
  roundDone,
  runMinDefault,
  setRunType,
  splitBlock,
  tick,
  tickRound,
  typeValue,
} from './core/draft';
import type { Draft, GymDraft, QuickDraft, RunDraft } from './core/draft';
import { lab, mmss, title } from './core/format';
import { lang, pl, setLang, tr } from './core/i18n';
import { allNames, findDef, newName, pickGroups, sameName, searchNames } from './core/picker';
import { exportText } from './core/progress';
import { parseLink, pickTheme } from './core/theme';
import type { Link } from './core/theme';
import { boxingSession, gymSession, quickSession, runSession } from './core/save';
import {
  REST_LINGER,
  SWITCH,
  adjustRest,
  dueCue,
  heldSec,
  holdAt,
  holdCues,
  holdEnd,
  newHold,
  recordHold,
  restAt,
  restCues,
  restIndex,
  restName,
  skipReady,
  startRest,
  timerCues,
  untickRest,
  volumeOf,
} from './core/timer';
import type { Hold, HoldState, Tone } from './core/timer';
import type { Session } from './core/types';
import { esc, newId } from './core/util';
import { importRuns } from './data/importer';
import { Store } from './data/store';
import type { Settings } from './data/store';
import { NEEDS_USER, SyncEngine, testConnection } from './data/sync';
import { beep, buzz, keepAwake, queueBeeps } from './ui/alerts';
import { initNav, layers, navTo } from './ui/nav';
import type { Layer } from './ui/nav';
import { initSort, stopSort } from './ui/sort';
import type { SortHost } from './ui/sort';
import { ctx, isMain, prefs, st, svc } from './ui/state';
import type { MainView, View } from './ui/state';
import { applyTheme } from './ui/theme';
import {
  appName,
  conflictHtml,
  exsHtml,
  finishHtml,
  holdHtml,
  importInner,
  paceHtml,
  paintVolume,
  pickChips,
  pickFoot,
  pickList,
  pickerHtml,
  pillLabel,
  quickHtml,
  restLine,
  setsDone,
  skipLabel,
  startNow,
  syncCard,
  timersCard,
  vBlock,
  vEdit,
  vLog,
  vRun,
  vSettings,
  vStats,
  vToday,
} from './ui/views';

const $ = <T extends HTMLElement = HTMLElement>(s: string): T | null => document.querySelector<T>(s);
const gymDraft = (): GymDraft | null => (st.draft && st.draft.kind !== 'run' ? st.draft : null);
const runDraft = (): RunDraft | null => (st.draft && st.draft.kind === 'run' ? st.draft : null);

let localError = '';
let updateSW: ((reload?: boolean) => Promise<void>) | undefined;

// State from the store

let seenVersion = -1;
let seenCoach: unknown;

/** Re-read sessions and coach from the store. True if anything changed. */
function refresh(): boolean {
  const store = svc.store;
  if (store.version === seenVersion) return false;
  seenVersion = store.version;
  const raw = store.get('coach');
  if (raw !== seenCoach) {
    seenCoach = raw;
    st.coach = raw ? normalizeCoach(raw) : EMPTY_COACH;
    st.hasCoach = !!raw;
    paintTheme();
  }
  st.S = store.merged();
  return true;
}

/** coach.json's colour, else the setup link's, else red. */
function paintTheme(): void {
  applyTheme(pickTheme(st.coach.theme, svc.store.get<Link>('link')?.theme));
}

let syncT: ReturnType<typeof setTimeout> | undefined;
const soonSync = (): void => {
  clearTimeout(syncT);
  syncT = setTimeout(() => void svc.sync.run(), 300);
};

function storageError(): void {
  localError = tr(
    'This phone could not save the last change. Free up some storage, then try again.',
    'Ce téléphone n’a pas pu enregistrer la dernière modification. Libère de l’espace, puis réessaie.',
  );
  paintNote();
}

/** Save a session: IndexedDB and the outbox at once, GitHub later. */
function put(s: Session): void {
  svc.store.enqueuePut(s).then(soonSync, storageError);
  refresh();
}

function del(id: string): void {
  svc.store.enqueueDel(id).then(soonSync, storageError);
  refresh();
}

// The workout draft survives app close and phone restarts. Every change is written at once
// (a debounced write can be lost if the app is closed right after a tap): one write at a time,
// and the latest state follows when it is done.

let draftBusy = false;
let draftDirty = false;

function keepDraft(): void {
  if (!st.draft) return;
  st.draft.t = Date.now();
  writeDraft();
}

function writeDraft(): void {
  if (!st.draft) return;
  if (draftBusy) {
    draftDirty = true;
    return;
  }
  draftBusy = true;
  svc.store
    .set('draft', st.draft)
    .catch(storageError)
    .finally(() => {
      draftBusy = false;
      if (draftDirty) {
        draftDirty = false;
        writeDraft();
      }
    });
}

function clearDraft(): void {
  st.draft = null;
  draftDirty = false;
  // Queued after any write in flight, so it always wins.
  svc.store.del('draft').catch(storageError);
  syncTicker();
}

// Painting

/** The tab bar, the page's language and the window title, in the app's language. */
function paintChrome(): void {
  document.documentElement.lang = lang();
  document.title = appName();
  const names: Record<MainView, string> = {
    today: tr('Today', 'Aujourd’hui'),
    log: tr('History', 'Historique'),
    stats: tr('Progress', 'Progrès'),
    set: tr('Settings', 'Réglages'),
  };
  const nav = $('#nav');
  nav?.setAttribute('aria-label', tr('Sections', 'Rubriques'));
  nav?.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
    const t = names[b.dataset.v as MainView];
    if (t && b.textContent !== t) b.textContent = t;
  });
}

function paint(): void {
  stopSort();
  if ((st.view === 'edit' && !gymDraft()) || (st.view === 'run' && !runDraft())) st.view = 'today';
  const v = st.view,
    g = gymDraft(),
    r = runDraft();
  document.body.dataset.view = v;
  ($('#main') as HTMLElement).innerHTML =
    v === 'today'
      ? vToday()
      : v === 'log'
        ? vLog()
        : v === 'stats'
          ? vStats()
          : v === 'set'
            ? vSettings()
            : v === 'edit' && g
              ? vEdit(g)
              : r
                ? vRun(r, runMinDefault(st.coach, r))
                : '';
  document.querySelectorAll<HTMLButtonElement>('#nav button').forEach((b) => {
    const on = b.dataset.v === v;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (v === 'edit') {
    paintCount();
    tickClock();
  }
  paintRest();
  paintNote();
}

/** After a sync: workout screens and Settings keep what is being typed. */
function repaint(): void {
  if (st.view === 'edit' || st.view === 'run') paintNote();
  else if (st.view === 'set') {
    const c = $('#sync-card');
    if (c) c.innerHTML = syncCard();
    paintNote();
  } else paint();
}

function go(v: View): void {
  // The result of an import was read where its button is: don't show it again elsewhere.
  if (v !== st.view && !st.importing && $('[data-imp]')) clearImportMsg();
  st.view = v;
  paint();
  window.scrollTo(0, 0);
}

function paintNote(): void {
  const n = $('#note') as HTMLElement,
    p = svc.sync.problem;
  const t = localError || (p && NEEDS_USER.includes(p.kind) && p.kind !== 'notoken' ? p.message : '');
  n.textContent = t;
  n.hidden = !t;
  paintStatus();
}

function paintStatus(): void {
  const sy = svc.sync,
    t = sy.status(),
    k = sy.problem?.kind,
    warn = !!k && NEEDS_USER.includes(k);
  document.querySelectorAll<HTMLElement>('.pill').forEach((el) => {
    el.textContent = t;
    el.setAttribute('aria-label', pillLabel(t));
    el.classList.toggle('alert', warn);
    el.classList.toggle('busy', sy.busy && !warn);
  });
}

/** The card of exercise i, or of the superset it is in. */
function paintEx(i: number): void {
  const d = gymDraft();
  if (d?.ex[i]) {
    const b = blockOf(d, i),
      el = $('#ex' + b[0]);
    if (el) el.innerHTML = vBlock(d, b);
  }
  paintCount();
}

function paintExs(): void {
  const d = gymDraft(),
    el = $('#exs');
  if (d && el) el.innerHTML = exsHtml(d);
  paintCount();
}

function paintCount(): void {
  const d = gymDraft(),
    el = $('#setc');
  if (d && el) {
    const [n, t] = counts(d);
    el.textContent = setsDone(n, t);
  }
}

/** Sticky header: elapsed time, and rest since the last tick unless the rest panel shows it. */
function tickClock(): void {
  const d = gymDraft();
  if (st.view !== 'edit' || !d || d.editing) return;
  const c = $('#clock');
  if (!c) return;
  const now = Date.now(),
    el = d.start ? Math.floor((now - d.start) / 60000) : 0,
    r = d.lastTick ? (now - d.lastTick) / 1000 : -1;
  c.textContent = el + ' min' + (!d.rest && r >= 0 && r < 1800 ? tr(' · rest ', ' · repos ') + mmss(r) : '');
}

// Timers: the rest countdown after a ticked set (kept in the draft) and the hold timer for timed
// sets (in memory). One 250 ms clock runs while either is on.

let hold: Hold | null = null;
let ticker: ReturnType<typeof setInterval> | undefined;
/** Time of the last clock tick: cues between it and now are played. */
let lastCheck = 0;

const setText = (el: Element | null | undefined, t: string): void => {
  if (el && el.textContent !== t) el.textContent = t;
};

/** The rest panel on the workout screen and the rest line on Today's resume card. */
function paintRest(now: number = Date.now()): void {
  const d = gymDraft(),
    r = d?.rest ?? null,
    v = r ? restAt(r, now) : null,
    el = $('#rest'),
    line = $('#rrest');
  document.body.classList.toggle('resting', !!r);
  const name = d && r ? restName(d, r) : '';
  const time = v ? (v.over ? '+' + mmss(Math.floor(-v.left)) : mmss(Math.ceil(v.left))) : '';
  if (line) {
    line.hidden = !r;
    setText(line, r && v ? restLine(name, time, v.over) : '');
  }
  if (!el) return;
  el.hidden = !r;
  if (!r || !v) return;
  el.classList.toggle('over', v.over);
  setText(el.querySelector('small'), restLine(name, '', v.over));
  setText(el.querySelector('b'), time);
  el.querySelectorAll<HTMLElement>('[data-a="radj"]').forEach((b) => (b.hidden = v.over));
  setText(el.querySelector('[data-a="rskip"]'), skipLabel(v.over));
  const bar = el.querySelector<HTMLElement>('.rbar i');
  if (bar) bar.style.transform = `scaleX(${v.frac})`;
}

function holdNote(h: Hold, s: HoldState): string {
  if (h.sides === 2)
    return s.phase === 'switch'
      ? tr('Second side next', 'Ensuite, deuxième côté')
      : s.side === 1
        ? tr('First side', 'Premier côté')
        : tr('Second side', 'Deuxième côté');
  if (h.mode === 'down') return tr('Stops by itself at 0:00', 'S’arrête tout seul à 0:00');
  if (h.goal && s.phase === 'hold' && s.held >= h.goal) return tr('Past your goal: keep going', 'Objectif dépassé : continue');
  return (h.goal ? tr('Goal ', 'Objectif ') + h.goal + ' s · ' : '') + tr('Tap Stop when you end the hold', 'Touche Stop à la fin du maintien');
}

function paintHold(now: number = Date.now()): void {
  const h = hold,
    el = $('#hold');
  if (!h || !el) return;
  const s = holdAt(h, now),
    lead = s.phase === 'ready' || s.phase === 'switch';
  el.className = 'hold ph-' + s.phase;
  setText(
    el.querySelector('.hp'),
    s.phase === 'ready' ? tr('Get ready', 'Prépare-toi') : s.phase === 'switch' ? tr('Switch sides', 'Change de côté') : tr('Hold', 'Tiens'),
  );
  const t = lead ? String(Math.ceil(s.left)) : mmss(h.mode === 'up' ? Math.floor(s.held) : Math.ceil(s.left)),
    dg = el.querySelector('.hd');
  setText(dg, t);
  dg?.classList.toggle('long', t.length > 5);
  const bar = el.querySelector<HTMLElement>('.hbar');
  if (bar) {
    bar.hidden = !lead && !h.goal;
    const f = lead ? 1 - s.left / (s.phase === 'ready' ? h.ready : SWITCH) : h.goal ? Math.min(1, s.held / h.goal) : 0;
    (bar.firstElementChild as HTMLElement).style.transform = `scaleX(${f})`;
  }
  setText(el.querySelector('.hn'), holdNote(h, s));
  const b = el.querySelector<HTMLElement>('.go');
  if (b) {
    b.dataset.a = lead ? 'hgo' : 'hstop';
    setText(b, lead ? startNow() : 'Stop');
  }
}

/** Every 250 ms while a timer is on: vibrations, the end of a hold, a rest that is long over, painting. */
function tickTimers(): void {
  const now = Date.now(),
    prev = lastCheck,
    d = gymDraft();
  lastCheck = now;
  if (hold) {
    const k = dueCue(holdCues(hold), prev, now);
    if (k) buzz(k);
    if (holdAt(hold, now).phase === 'done') endHold(hold.goal, holdEnd(hold));
    else paintHold(now);
  } else if (d?.rest) {
    const k = dueCue(restCues(d.rest), prev, now);
    if (k) buzz(k);
    if (now - d.rest.end > REST_LINGER * 1000) {
      d.rest = null;
      keepDraft();
    }
  }
  paintRest(now);
  syncTicker();
}

/**
 * After any change to a timer: run the clock only while one is on, queue its beeps, and keep the
 * screen on while it counts down.
 */
function syncTicker(): void {
  const d = gymDraft(),
    r = d?.rest,
    p = prefs(),
    on = !!hold || !!r;
  if (on && !ticker) {
    lastCheck = Date.now();
    ticker = setInterval(tickTimers, 250);
  } else if (!on && ticker) {
    clearInterval(ticker);
    ticker = undefined;
  }
  queueBeeps(p.sound ? timerCues(d, hold, p.rest) : [], p);
  keepAwake(!!hold || (!!r && Date.now() < r.end));
}

/** After a set or a superset's round is ticked: start its rest, or clear the last one when rest timers are off. */
function restAfter(d: GymDraft, i: number, j: number): void {
  if (prefs().rest) startRest(d, i, j, d.lastTick || Date.now());
  else d.rest = null;
}

function openHold(i: number, j: number): void {
  const d = gymDraft(),
    e = d?.ex[i];
  if (!d || !e || d.editing || hold || !e.sets[j] || e.sets[j].done) return;
  const now = Date.now();
  hold = newHold(e, i, j, now, prefs().ready);
  // Starting a set ends the rest.
  if (d.rest) {
    d.rest = null;
    keepDraft();
  }
  hideToast();
  const el = $('#hold') as HTMLElement;
  el.innerHTML = holdHtml(hold, e);
  el.hidden = false;
  navTo([...layers(), 'hold']);
  lastCheck = now;
  paintHold(now);
  paintRest(now);
  syncTicker();
  el.querySelector<HTMLElement>('.go')?.focus();
}

function closeHoldUI(): void {
  hold = null;
  const el = $('#hold') as HTMLElement;
  el.hidden = true;
  el.innerHTML = '';
  syncTicker();
}

function closeHold(): void {
  if (!hold) return;
  closeHoldUI();
  const l = layers();
  if (l[l.length - 1] === 'hold') navTo(l.slice(0, -1));
}

/** A hold that ended or was stopped: its time goes in the set, which is ticked, and the rest starts. */
function endHold(sec: number, at: number): void {
  const h = hold,
    d = gymDraft();
  closeHold();
  if (!h || !d || !recordHold(d, h, sec, at, prefs().rest)) return;
  keepDraft();
  paintEx(h.i);
  paintRest();
  syncTicker();
}

let toastT: ReturnType<typeof setTimeout> | undefined;
let toastFn: (() => void) | null = null;

function toast(msg: string, undo?: () => void): void {
  const t = $('#toast') as HTMLElement;
  t.innerHTML = '<span></span>' + (undo ? `<button data-a="undo">${tr('Undo', 'Annuler')}</button>` : '');
  (t.firstChild as HTMLElement).textContent = msg;
  t.hidden = false;
  toastFn = undo ?? null;
  clearTimeout(toastT);
  toastT = setTimeout(
    () => {
      t.hidden = true;
      toastFn = null;
    },
    undo ? 6000 : 2800,
  );
}

// Navigation: tabs, workout screens and sheets, each a history entry for Android's Back.

const base = (v: MainView): Layer[] => (v === 'today' ? [] : ['tab']);
const sheetOpen = (): boolean => !($('#sheet') as HTMLElement).hidden;

function showTab(v: MainView): void {
  if (sheetOpen()) closeSheetUI();
  navTo(base(v));
  go(v);
}

function openScreen(v: 'edit' | 'run'): void {
  if (isMain(st.view)) st.prevView = st.view;
  if (sheetOpen()) closeSheetUI();
  navTo([...base(st.prevView), 'screen']);
  go(v);
}

function leaveScreen(to: MainView = st.prevView): void {
  if (sheetOpen()) closeSheetUI();
  navTo(base(to));
  go(to);
}

function hideToast(): void {
  clearTimeout(toastT);
  ($('#toast') as HTMLElement).hidden = true;
  toastFn = null;
}

/** `cls` styles the sheet's body: 'pk' makes it the full-screen exercise picker. */
function openSheet(h: string, cls = ''): void {
  // A toast about the last action would cover the sheet's buttons.
  hideToast();
  const b = $('#sheet-b') as HTMLElement;
  b.className = 'sh-b' + (cls ? ' ' + cls : '');
  b.innerHTML = h;
  const sh = $('#sheet') as HTMLElement;
  if (sh.hidden) {
    sh.hidden = false;
    navTo([...layers(), 'sheet']);
  }
}

function closeSheetUI(): void {
  ($('#sheet') as HTMLElement).hidden = true;
  const b = $('#sheet-b') as HTMLElement;
  b.className = 'sh-b';
  b.innerHTML = '';
  st.qd = null;
  st.pk = null;
  st.pending = null;
}

function closeSheet(): void {
  if (!sheetOpen()) return;
  closeSheetUI();
  const l = layers();
  if (l[l.length - 1] === 'sheet') navTo(l.slice(0, -1));
}

function onBack(layer: Layer): void {
  if (layer === 'sheet') closeSheetUI();
  else if (layer === 'hold') closeHoldUI();
  else if (layer === 'screen') go(st.prevView);
  else go('today');
}

// Actions

function conflict(next: () => void): void {
  st.pending = next;
  openSheet(conflictHtml());
}

function startTpl(name: string): void {
  const d = st.draft;
  if (d && !(d.kind !== 'run' && d.tpl === name && !d.editing)) return conflict(() => startTpl(name));
  if (!d) {
    st.draft = build(ctx(), name);
    keepDraft();
  }
  openScreen('edit');
}

function openRun(type: string | null): void {
  const d = st.draft;
  if (d && !(d.kind === 'run' && !d.editing)) return conflict(() => openRun(type));
  if (!d) {
    const types = Object.keys(st.coach.runTypes);
    const t = type || planFor(st.coach, today()).find((p) => p.r)?.r || (types.includes('Easy') ? 'Easy' : (types[0] ?? 'Easy'));
    st.draft = buildRun(ctx(), t);
    keepDraft();
    if (!st.importing) clearImportMsg();
  } else if (type && d.kind === 'run' && d.type !== type && !d.mm && !d.ss) {
    setRunType(ctx(), type, d);
    keepDraft();
  }
  openScreen('run');
}

function openSession(id: string): void {
  const s = st.S.find((x) => x.id === id);
  if (!s) return;
  if (s.kind === 'box' || s.kind === 'oth') return quick(s.kind, s);
  if (st.draft && st.draft.id !== id) return conflict(() => openSession(id));
  if (!st.draft) {
    st.draft = draftFrom(ctx(), s);
    keepDraft();
  }
  openScreen(s.kind === 'run' ? 'run' : 'edit');
}

function pick(t: string): void {
  if (st.coach.templates[t]) return startTpl(t);
  if (t === 'Run') return openRun(null);
  if (t === 'Boxing') return quick('box');
  if (t === 'Other sport') return quick('oth');
}

function quick(kind: 'box' | 'oth', s?: Session): void {
  st.qd = s
    ? { id: s.id, kind, tpl: s.tpl, date: s.date, min: String(s.min ?? ''), rpe: s.rpe || null, notes: s.notes || '', edit: true, orig: s }
    : { id: newId(), kind, tpl: kind === 'box' ? 'Boxing' : 'Padel', date: today(), min: String(kind === 'box' ? 20 : 60), rpe: null, notes: '' };
  openSheet(quickHtml(st.qd));
}

// The exercise picker (views.ts): opened from the workout screen, it adds the names picked.

/** The group last shown, shown again the next time the picker opens. */
let pickGrp = '';

function openPicker(): void {
  const d = gymDraft();
  if (!d) return;
  const groups = pickGroups(st.coach, st.S),
    grp = groups.some((g) => g.id === pickGrp) ? pickGrp : (groups[0]?.id ?? 'all');
  st.pk = { q: '', grp, sel: [], made: [] };
  openSheet(pickerHtml(st.pk, d), 'pk');
}

/** After the search or the group changed: the chips, the clear button and the list. */
function paintPick(top = false): void {
  const p = st.pk,
    d = gymDraft();
  if (!p || !d) return;
  const searching = !!p.q.trim(),
    g = $('#pk-g'),
    x = $('#pk-x'),
    l = $('#pk-l');
  if (g) {
    g.hidden = searching;
    if (!searching) g.innerHTML = pickChips(p);
  }
  if (x) x.hidden = !p.q;
  if (l) {
    l.innerHTML = pickList(p, d);
    if (top) l.scrollTop = 0;
  }
  paintPickFoot();
}

function paintPickFoot(): void {
  const f = $('#pk-f');
  if (f && st.pk) f.innerHTML = pickFoot(st.pk);
}

/** Pick a name (a new one joins the list), and empty the search. */
function pickName(name: string): void {
  const p = st.pk;
  if (!p) return;
  if (!allNames(st.coach, st.S, p.made).includes(name)) p.made.push(name);
  if (!p.sel.includes(name)) p.sel.push(name);
  p.q = '';
  const q = $<HTMLInputElement>('#pk-q');
  if (q) q.value = '';
  paintPick(true);
}

/**
 * Enter in the search: the name it spells, or its only result, or a new exercise when nothing
 * matches. With several results it only closes the keyboard, so the list shows.
 */
function pickEnter(inp: HTMLInputElement): void {
  const p = st.pk;
  if (!p) return;
  const all = allNames(st.coach, st.S, p.made),
    hits = searchNames(all, p.q),
    n = newName(p.q),
    name = sameName(all, p.q) ?? (hits.length === 1 ? hits[0] : !hits.length && n ? n : undefined);
  if (name) pickName(name);
  inp.blur();
}

function addPicked(): void {
  const d = gymDraft(),
    p = st.pk;
  if (!d || !p || !p.sel.length) return;
  const first = d.ex.length;
  for (const name of p.sel) d.ex.push(mkEx(ctx(), name, findDef(st.coach, name, d.tpl)?.def ?? null, d.tpl));
  keepDraft();
  closeSheet();
  paintExs();
  $('#ex' + first)?.scrollIntoView({ block: 'center' });
}

/** Exercises are reordered by holding a title, then dragging it (ui/sort.ts). */
const sortHost: SortHost = {
  list: () => (st.view === 'edit' && gymDraft() && !hold && !sheetOpen() ? $('#exs') : null),
  // An Undo would put a removed exercise back at its old place, no longer the right one.
  onLift: hideToast,
  onMove(from, to) {
    const d = gymDraft();
    if (!d) return;
    moveBlock(d, from, to);
    paintExs();
    keepDraft();
  },
};

function finishSheet(): void {
  const d = gymDraft();
  if (!d) return;
  if (!d.editing && d.min === '') {
    const el = d.start ? Math.round((Date.now() - d.start) / 60000) : 0;
    d.min = String(el >= 10 && el <= 240 ? el : d.kind === 'cal' ? 45 : 60);
    keepDraft();
  }
  openSheet(finishHtml(d));
}

function saveGym(force: boolean): void {
  const d = gymDraft();
  if (!d) return;
  const s = gymSession(d, force, st.S.find((x) => x.id === d.id) ?? null);
  if (!s) {
    const w = $('#warn');
    if (w) {
      w.hidden = false;
      w.innerHTML = force
        ? tr('Fill in at least one set first.', 'Remplis d’abord au moins une série.')
        : tr('No sets ticked yet. ', 'Aucune série cochée. ') +
          `<button class="sm" data-a="saveall">${tr('Save every set as done', 'Tout enregistrer comme fait')}</button>`;
    }
    return;
  }
  const ed = d.editing;
  put(s);
  clearDraft();
  leaveScreen('today');
  const n = (s.ex ?? []).reduce((a, e) => a + e.sets.length, 0);
  toast((ed ? changesSaved() : tr(lab(s.tpl) + ' saved', 'Enregistré : ' + lab(s.tpl))) + ' · ' + n + ' ' + pl(n, 'set', 'sets', 'série', 'séries'));
}

const changesSaved = (): string => tr('Changes saved', 'Modifications enregistrées');
const discarded = (): string => tr('Discarded', 'Abandonné');

function saveRun(): void {
  const d = runDraft();
  if (!d) return;
  const s = runSession(st.coach, d, st.S.find((x) => x.id === d.id) ?? null);
  if (typeof s === 'string') {
    const w = $('#warn');
    if (w) {
      w.hidden = false;
      w.textContent = s;
    }
    return;
  }
  const ed = d.editing,
    r = s.run;
  put(s);
  clearDraft();
  leaveScreen('today');
  toast((ed ? changesSaved() : tr('Run saved', 'Course enregistrée')) + (r ? ' · ' + mmss(r.sec / r.km) + ' /km' : ''));
}

// Import from Garmin: the Import runs workflow in the repo brings the runs, a sync shows them.

/** A new run form with nothing typed in: it can go when the import brings the run. */
const untouched = (d: RunDraft): boolean => !d.editing && !d.mm && !d.ss && !d.hr && !d.notes.trim() && !d.rpe;

function clearImportMsg(): void {
  st.importMsg = st.importUrl = '';
  st.importBad = false;
}

function paintImport(): void {
  document.querySelectorAll<HTMLElement>('[data-imp]').forEach((el) => {
    el.innerHTML = importInner(el.dataset.imp ?? '', el.dataset.r);
  });
}

async function startImport(): Promise<void> {
  if (st.importing) return;
  st.importing = true;
  st.importBad = false;
  st.importUrl = '';
  st.importMsg = tr('Starting the import on GitHub…', 'Lancement de l’import sur GitHub…');
  paintImport();
  const r = await importRuns({
    sync: svc.sync,
    store: svc.store,
    onStep: (t) => {
      st.importMsg = t;
      paintImport();
    },
  });
  st.importing = false;
  if (!r.ok) {
    st.importMsg = r.message;
    st.importBad = true;
    st.importUrl = r.url ?? '';
    paintImport();
    return;
  }
  const first = r.added[0];
  if (!first) {
    st.importMsg = tr(
      'No new run on Garmin yet. Has the watch synced? Try again in a minute.',
      'Pas encore de nouvelle course sur Garmin. La montre a-t-elle synchronisé ? Réessaie dans une minute.',
    );
    paintImport();
    return;
  }
  // An older run came in, but the one planned today is still missing: its card says so.
  st.importMsg =
    st.view === 'today' && !r.added.some((s) => s.date === today())
      ? tr('Today’s run is not on Garmin yet. Try again in a minute.', 'La course du jour n’est pas encore sur Garmin. Réessaie dans une minute.')
      : '';
  const d = runDraft(),
    empty = !!d && untouched(d);
  if (empty) clearDraft();
  if (empty && st.view === 'run') leaveScreen('today');
  else if (empty && st.view === 'today') paint();
  else paintImport();
  toast(
    r.added.length === 1
      ? tr(title(first) + ' run imported', 'Course importée : ' + title(first))
      : tr(r.added.length + ' runs imported', r.added.length + ' courses importées'),
  );
}

function copyExport(): void {
  const t = exportText(st.coach, st.S, today());
  const fallback = () => {
    openSheet(
      `<h2>${tr('Copy your log', 'Copier ton journal')}</h2><p>${tr(
        'Select all the text below, then copy it.',
        'Sélectionne tout le texte ci-dessous, puis copie-le.',
      )}</p><label>${tr('Your log', 'Ton journal')}<textarea id="exp" rows="12" readonly>${esc(t)}</textarea></label>`,
    );
    const ta = $<HTMLTextAreaElement>('#exp');
    if (ta) {
      ta.focus();
      ta.select();
    }
  };
  try {
    const p = navigator.clipboard?.writeText(t);
    if (p) p.then(() => toast(tr('Log copied as text', 'Journal copié en texte')), fallback);
    else fallback();
  } catch {
    fallback();
  }
}

// Settings

function settingsMsg(text: string, kind: '' | 'good' | 'bad' = ''): void {
  const m = $('#s-msg');
  if (!m) return;
  m.textContent = text;
  m.className = 'smsg' + (kind ? ' ' + kind : '');
  m.hidden = !text;
}

function readSettings(): Settings | null {
  const owner = $<HTMLInputElement>('#s-owner')?.value.trim() ?? '',
    repo = $<HTMLInputElement>('#s-repo')?.value.trim() ?? '',
    typed = $<HTMLInputElement>('#s-token')?.value.trim() ?? '';
  if (!owner || !repo) {
    settingsMsg(tr('Fill in the repo owner and name.', 'Remplis le propriétaire et le nom du dépôt.'), 'bad');
    return null;
  }
  return { owner, repo, token: typed || svc.store.get<Settings>('settings')?.token || '' };
}

async function saveSettings(): Promise<void> {
  const s = readSettings();
  if (!s) return;
  if (!s.token) {
    settingsMsg(pasteToken(), 'bad');
    $('#s-token')?.focus();
    return;
  }
  try {
    await svc.store.set('settings', s);
  } catch {
    settingsMsg(tr('Could not save on this phone.', 'Impossible d’enregistrer sur ce téléphone.'), 'bad');
    return;
  }
  const tk = $<HTMLInputElement>('#s-token');
  if (tk) tk.value = '';
  settingsMsg(tr('Saved. Syncing…', 'Enregistré. Synchro…'));
  await svc.sync.run();
  if (st.view !== 'set') return;
  paint();
  const p = svc.sync.problem;
  settingsMsg(p ? p.message : tr('Saved and synced.', 'Enregistré et synchronisé.'), p ? 'bad' : 'good');
}

const pasteToken = (): string => tr('Paste your token first.', 'Colle d’abord ton token.');

async function testSettings(): Promise<void> {
  const s = readSettings();
  if (!s) return;
  if (!s.token) {
    settingsMsg(pasteToken(), 'bad');
    return;
  }
  settingsMsg(tr('Testing…', 'Test en cours…'));
  const r = await testConnection(s);
  settingsMsg(r.text + (r.warn ? ' ' + r.warn : ''), r.ok && !r.warn ? 'good' : 'bad');
}

async function forgetToken(): Promise<void> {
  const s = svc.store.get<Settings>('settings');
  await svc.store.set('settings', { owner: s?.owner ?? '', repo: s?.repo ?? 'training-data', token: '' });
  await svc.sync.run();
  paint();
  toast(tr('Token removed from this phone', 'Token retiré de ce téléphone'));
}

/** Settings → Language: kept on this phone, the screen redrawn at once. */
function chooseLang(l: string): void {
  if (setLang(l) === document.documentElement.lang) return;
  svc.store.set('lang', lang()).catch(storageError);
  paintChrome();
  paint();
}

// Events

/** An effort was tapped: only its chip stays on. Not a redraw, so a note being typed stays put. */
function paintChips(b: HTMLElement, rpe: number | null): void {
  b.parentElement?.querySelectorAll<HTMLElement>('.chip').forEach((c) => {
    const on = Number(c.dataset.v) === rpe;
    c.classList.toggle('on', on);
    c.setAttribute('aria-pressed', String(on));
  });
}

document.addEventListener('click', (e) => {
  const tgt = e.target as HTMLElement;
  if (tgt.id === 'sheet') {
    closeSheet();
    return;
  }
  const b = tgt.closest<HTMLElement>('[data-a]');
  if (!b) return;
  if (b.dataset.confirm && !b.classList.contains('armed')) {
    b.classList.add('armed');
    b.dataset.label = b.textContent ?? '';
    b.textContent = tr('Tap again to confirm', 'Touche encore pour confirmer');
    setTimeout(() => {
      if (b.isConnected && b.classList.contains('armed')) {
        b.classList.remove('armed');
        b.textContent = b.dataset.label ?? '';
      }
    }, 3000);
    return;
  }
  const a = b.dataset.a,
    i = Number(b.dataset.i),
    j = Number(b.dataset.j),
    v = b.dataset.v ?? '',
    g = gymDraft(),
    ex = g?.ex[i];
  switch (a) {
    case 'nav':
      showTab(v as MainView);
      break;
    case 'pick':
      pick(b.dataset.t ?? '');
      break;
    case 'start':
      startTpl(b.dataset.t ?? '');
      break;
    case 'run':
      openRun(b.dataset.r || null);
      break;
    case 'box20': {
      const s = boxingSession(newId(), today());
      put(s);
      paint();
      toast(tr('Boxing 20 min logged', 'Noté : Boxe 20 min'), () => {
        del(s.id);
        paint();
      });
      break;
    }
    case 'resume':
    case 'cres':
      if (st.draft) openScreen(st.draft.kind === 'run' ? 'run' : 'edit');
      break;
    case 'drop':
      clearDraft();
      paint();
      toast(discarded());
      break;
    case 'open':
      openSession(b.dataset.id ?? '');
      break;
    case 'more':
      st.logLimit += 60;
      paint();
      break;
    case 'leave':
      leaveScreen();
      break;
    case 'tick': {
      if (!g || !ex) break;
      const was = !!ex.sets[j]?.done;
      if (!tick(g, i, j)) {
        paintEx(i);
        $('#v-' + i + '-' + j)?.focus();
      } else {
        const done = !!ex.sets[j]?.done;
        if (done && !was) restAfter(g, i, j);
        else if (was && !done) untickRest(g, i, j);
        paintEx(i);
      }
      keepDraft();
      paintRest();
      syncTicker();
      break;
    }
    case 'round': {
      if (!g || !ex) break;
      const miss = tickRound(g, i, j);
      if (miss < 0) {
        if (roundDone(g, i, j)) restAfter(g, i, j);
        else untickRest(g, i, j);
      }
      paintEx(i);
      if (miss >= 0) $('#v-' + miss + '-' + j)?.focus();
      keepDraft();
      paintRest();
      syncTicker();
      break;
    }
    case 'sssplit':
    case 'ssjoin':
      if (g && ex) {
        splitBlock(g, i, a === 'sssplit');
        paintExs();
        paintRest();
        keepDraft();
      }
      break;
    case 'rate':
      if (ex) {
        ex.rate = !ex.rate;
        paintEx(i);
        keepDraft();
      }
      break;
    case 'xrpe':
      if (ex) {
        const n = Number(v);
        ex.rpe = ex.rpe === n ? null : n;
        paintChips(b, ex.rpe);
        keepDraft();
      }
      break;
    case 'hold':
      openHold(i, j);
      break;
    case 'hgo':
      if (hold) {
        skipReady(hold, Date.now());
        const p = prefs();
        if (p.sound) beep('go', p);
        lastCheck = Date.now();
        paintHold();
        syncTicker();
      }
      break;
    case 'hstop': {
      // Under a second in: the second tap of a double tap on Start now. Cancel is for cancelling.
      const now = Date.now(),
        sec = hold ? heldSec(hold, now) : 0;
      if (sec >= 1) endHold(sec, now);
      break;
    }
    case 'hcancel':
      closeHold();
      break;
    case 'radj':
    case 'rskip': {
      const d = gymDraft(),
        r = d?.rest;
      if (!d || !r) break;
      if (a === 'rskip') d.rest = null;
      else {
        adjustRest(d, Number(v), Date.now());
        paintEx(restIndex(d, r));
      }
      keepDraft();
      paintRest();
      syncTicker();
      break;
    }
    case 'all': {
      if (!g || !ex) break;
      let miss = '';
      for (const x of blockOf(g, i))
        g.ex[x]?.sets.forEach((_s, k) => {
          if (!tick(g, x, k, true) && !miss) miss = '#v-' + x + '-' + k;
        });
      paintEx(i);
      keepDraft();
      if (miss) $(miss)?.focus();
      break;
    }
    case 'addset':
      if (g && ex) {
        addRound(g, i);
        paintEx(i);
        keepDraft();
      }
      break;
    case 'subset':
      if (g && ex && removeRound(g, i)) {
        paintEx(i);
        keepDraft();
      }
      break;
    case 'unit':
      if (ex) {
        cycleUnit(ex);
        paintEx(i);
        keepDraft();
      }
      break;
    case 'rmex': {
      if (!g || !ex) break;
      g.ex.splice(i, 1);
      paintExs();
      keepDraft();
      toast(tr('Removed ', 'Retiré : ') + ex.name, () => {
        const d = gymDraft();
        if (d) {
          d.ex.splice(i, 0, ex);
          paintExs();
          keepDraft();
        }
      });
      break;
    }
    case 'pkopen':
      openPicker();
      break;
    case 'pkclose':
      closeSheet();
      break;
    case 'pkgrp':
      if (st.pk) {
        st.pk.grp = pickGrp = v;
        paintPick(true);
      }
      break;
    case 'pksel': {
      const p = st.pk,
        n = b.dataset.n ?? '';
      if (!p || !n) break;
      const k = p.sel.indexOf(n);
      if (k >= 0) p.sel.splice(k, 1);
      else p.sel.push(n);
      b.classList.toggle('on', k < 0);
      b.setAttribute('aria-pressed', String(k < 0));
      paintPickFoot();
      break;
    }
    case 'pknew':
      if (st.pk) pickName(sameName(allNames(st.coach, st.S, st.pk.made), st.pk.q) ?? newName(st.pk.q));
      break;
    case 'pkclr':
      if (st.pk) {
        st.pk.q = '';
        const q = $<HTMLInputElement>('#pk-q');
        if (q) {
          q.value = '';
          q.focus();
        }
        paintPick(true);
      }
      break;
    case 'pkadd':
      addPicked();
      break;
    case 'finish':
      finishSheet();
      break;
    case 'save':
      saveGym(false);
      break;
    case 'saveall':
      saveGym(true);
      break;
    case 'rpe': {
      const d = st.draft;
      if (!d) break;
      const n = Number(v);
      d.rpe = d.rpe === n ? null : n;
      paintChips(b, d.rpe);
      keepDraft();
      break;
    }
    case 'discard':
      clearDraft();
      leaveScreen('today');
      toast(discarded());
      break;
    case 'delete': {
      const d = st.draft;
      if (!d) break;
      const orig = st.S.find((x) => x.id === d.id);
      del(d.id);
      clearDraft();
      leaveScreen('log');
      if (orig)
        toast(tr('Session deleted', 'Séance supprimée'), () => {
          put(orig);
          paint();
        });
      break;
    }
    case 'rtype': {
      const d = runDraft();
      if (d) {
        setRunType(ctx(), v, d);
        keepDraft();
        paint();
      }
      break;
    }
    case 'saverun':
      saveRun();
      break;
    case 'qsport':
    case 'qmin':
    case 'qrpe': {
      const q = st.qd;
      if (!q) break;
      if (a === 'qsport') q.tpl = v;
      else if (a === 'qmin') q.min = v;
      else q.rpe = q.rpe === Number(v) ? null : Number(v);
      ($('#sheet-b') as HTMLElement).innerHTML = quickHtml(q);
      break;
    }
    case 'qsave': {
      const q = st.qd;
      if (!q) break;
      const s = quickSession(q);
      put(s);
      closeSheet();
      paint();
      const what = lab(q.tpl) + (s.min ? ' ' + s.min + ' min' : '');
      toast(q.edit ? changesSaved() : tr(what + ' logged', 'Noté : ' + what));
      break;
    }
    case 'qdel': {
      const q = st.qd;
      if (!q) break;
      const o = q.orig;
      del(q.id);
      closeSheet();
      paint();
      if (o)
        toast(tr('Deleted', 'Supprimé'), () => {
          put(o);
          paint();
        });
      break;
    }
    case 'cnew': {
      const f = st.pending;
      clearDraft();
      closeSheet();
      paint();
      f?.();
      break;
    }
    case 'undo': {
      const f = toastFn;
      hideToast();
      f?.();
      break;
    }
    case 'copy':
      copyExport();
      break;
    case 'import':
      void startImport();
      break;
    case 'syncnow':
      localError = '';
      void svc.sync.run();
      break;
    case 'ssave':
      void saveSettings();
      break;
    case 'stest':
      void testSettings();
      break;
    case 'sforget':
      void forgetToken();
      break;
    case 'reload':
      void updateSW?.(true);
      break;
    case 'lang':
      chooseLang(v);
      break;
    case 'pref': {
      const k = b.dataset.k,
        p = prefs();
      if (k === 'rest' || k === 'sound' || k === 'bg') p[k] = !p[k];
      else if (k === 'ready') p.ready = Number(v);
      else if (k === 'tone') p.tone = v as Tone;
      else break;
      svc.store.set('timers', p).catch(storageError);
      const c = $('#tmr-card');
      if (c) c.innerHTML = timersCard();
      // Hear what was chosen.
      if (k === 'tone' || k === 'bg' || (k === 'sound' && p.sound)) beep('end', p);
      break;
    }
  }
});

const QUICK_FIELDS = ['date', 'min', 'notes'] as const;
const DRAFT_FIELDS = ['date', 'min', 'notes'] as const;
const RUN_FIELDS = ['reps', 'rm', 'km', 'mm', 'ss', 'hr'] as const;
const isOf = <T extends string>(list: readonly T[], x: string | undefined): x is T => !!x && (list as readonly string[]).includes(x);

/** The volume slider: its number follows the finger, then letting go keeps it and plays it. */
document.addEventListener('change', (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id !== 't-vol') return;
  const p = { ...prefs(), volume: volumeOf(Number(t.value)) };
  svc.store.set('timers', p).catch(storageError);
  beep('end', p);
});

document.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement,
    ds = t.dataset;
  if (t.id === 't-vol') {
    paintVolume(t);
    return;
  }
  if (t.id === 'pk-q') {
    if (st.pk) {
      st.pk.q = t.value;
      paintPick(true);
    }
    return;
  }
  if (ds.q !== undefined) {
    const q: QuickDraft | null = st.qd;
    if (q && isOf(QUICK_FIELDS, ds.q)) q[ds.q] = t.value;
    return;
  }
  const d: Draft | null = st.draft;
  if (!d) return;
  if (ds.f === 'kg' || ds.f === 'v') {
    const ex = gymDraft()?.ex[Number(ds.i)];
    if (!ex) return;
    for (const k of typeValue(ex, Number(ds.j), ds.f, t.value)) {
      const el = $<HTMLInputElement>('#' + ds.f + '-' + ds.i + '-' + k);
      if (el) el.placeholder = t.value;
    }
    keepDraft();
    return;
  }
  if (ds.xn !== undefined) {
    const ex = gymDraft()?.ex[Number(ds.xn)];
    if (ex) {
      ex.notes = t.value;
      keepDraft();
    }
    return;
  }
  if (isOf(DRAFT_FIELDS, ds.d)) {
    d[ds.d] = t.value;
    keepDraft();
    return;
  }
  const r = runDraft();
  if (r && isOf(RUN_FIELDS, ds.r)) {
    r[ds.r] = t.value;
    keepDraft();
    const p = $('#pace');
    if (p) p.innerHTML = paceHtml(r);
    const m = $<HTMLInputElement>('#f-min');
    if (m) m.placeholder = String(runMinDefault(st.coach, r));
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && hold) {
    closeHold();
    return;
  }
  if (e.key === 'Escape' && sheetOpen()) {
    closeSheet();
    return;
  }
  if (e.key !== 'Enter') return;
  const t = e.target as HTMLElement,
    ds = t.dataset;
  if (ds.f === 'kg') {
    e.preventDefault();
    $('#v-' + ds.i + '-' + ds.j)?.focus();
  } else if (ds.f === 'v') {
    e.preventDefault();
    t.blur();
  } else if (t.id === 'pk-q') {
    e.preventDefault();
    pickEnter(t as HTMLInputElement);
  } else if (t.id === 's-owner') {
    e.preventDefault();
    $('#s-repo')?.focus();
  } else if (t.id === 's-repo') {
    e.preventDefault();
    $('#s-token')?.focus();
  } else if (t.id === 's-token') {
    e.preventDefault();
    void saveSettings();
  }
});

// Boot

function onSync(): void {
  if (refresh()) repaint();
  else paintNote();
}

async function boot(): Promise<void> {
  // A setup link (?theme=purple&repo=…) colours the app at once, and is kept on this phone.
  const link = parseLink(location.search);
  if (link.theme) applyTheme(link.theme);
  let store: Store;
  try {
    store = await Store.open();
  } catch {
    ($('#main') as HTMLElement).innerHTML = `<div class="band"><div class="wrap"><p>${appName()}</p><h1>${tr(
      'Storage unavailable',
      'Stockage indisponible',
    )}</h1></div></div><div class="wrap"><p class="empty">${tr(
      'This browser does not let the app save data. Open it in Chrome or Safari, outside a private tab.',
      'Ce navigateur ne permet pas à l’app d’enregistrer des données. Ouvre-la dans Chrome ou Safari, hors navigation privée.',
    )}</p></div>`;
    return;
  }
  svc.store = store;
  // French unless English was chosen in Settings.
  setLang(store.get('lang'));
  paintChrome();
  if (link.theme || link.repo) await store.set('link', { ...store.get<Link>('link'), ...link }).catch(() => undefined);
  svc.sync = new SyncEngine({ store, onChange: onSync, online: () => navigator.onLine });
  const d = store.get<Draft>('draft');
  if (d && d.id && d.kind) st.draft = d;
  refresh();
  paintTheme();
  initNav(onBack);
  initSort(sortHost);
  paint();
  syncTicker();
  void navigator.storage?.persist?.().catch(() => false);
  void svc.sync.run();
  setInterval(tickClock, 1000);
  setInterval(() => {
    paintStatus();
    if (svc.store.outbox.size) void svc.sync.run();
  }, 30000);
  addEventListener('online', () => void svc.sync.run());
  addEventListener('offline', () => void svc.sync.run());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      // Timers were asleep with the phone: catch up, and ask again to keep the screen on.
      if (hold || gymDraft()?.rest) tickTimers();
      void svc.sync.run();
      if (st.view === 'today' || st.view === 'log' || st.view === 'stats') paint();
    }
  });
  try {
    updateSW = registerSW({
      onNeedRefresh() {
        st.updateReady = true;
        if (st.view === 'today' || st.view === 'set') paint();
      },
      // The app can stay open for days on a phone: look for a new version every hour.
      onRegisteredSW(_url, r) {
        if (r) setInterval(() => void r.update().catch(() => undefined), 3_600_000);
      },
    });
  } catch {
    /* no service worker (dev or unsupported) */
  }
}

void boot();
