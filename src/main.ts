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
import { EMPTY_COACH, normalizeCoach, planFor, tplEx } from './core/coach';
import { today } from './core/dates';
import {
  addSet,
  build,
  buildRun,
  bump,
  counts,
  cycleUnit,
  draftFrom,
  mkEx,
  removeSet,
  runMinDefault,
  setRunType,
  tick,
  typeValue,
} from './core/draft';
import type { Draft, GymDraft, QuickDraft, RunDraft } from './core/draft';
import { lab, mmss, title } from './core/format';
import { exportText } from './core/progress';
import { boxingSession, gymSession, quickSession, runSession } from './core/save';
import type { Session } from './core/types';
import { esc, newId } from './core/util';
import { importRuns } from './data/importer';
import { Store } from './data/store';
import type { Settings } from './data/store';
import { NEEDS_USER, SyncEngine, testConnection } from './data/sync';
import { initNav, layers, navTo } from './ui/nav';
import type { Layer } from './ui/nav';
import { ctx, isMain, st, svc } from './ui/state';
import type { MainView, View } from './ui/state';
import {
  conflictHtml,
  exsHtml,
  finishHtml,
  importInner,
  paceHtml,
  quickHtml,
  syncCard,
  vEdit,
  vEx,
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
  }
  st.S = store.merged();
  return true;
}

let syncT: ReturnType<typeof setTimeout> | undefined;
const soonSync = (): void => {
  clearTimeout(syncT);
  syncT = setTimeout(() => void svc.sync.run(), 300);
};

function storageError(): void {
  localError = 'This phone could not save the last change. Free up some storage, then try again.';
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
}

// Painting

function paint(): void {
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
    el.setAttribute('aria-label', t + '. Tap to sync now');
    el.classList.toggle('alert', warn);
    el.classList.toggle('busy', sy.busy && !warn);
  });
}

function paintEx(i: number): void {
  const d = gymDraft(),
    e = d?.ex[i],
    el = $('#ex' + i);
  if (d && e && el) el.innerHTML = vEx(d, e, i);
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
    el.textContent = n + ' of ' + t + ' sets done';
  }
}

/** Sticky header: elapsed time and rest since the last tick. */
function tickClock(): void {
  const d = gymDraft();
  if (st.view !== 'edit' || !d || d.editing) return;
  const c = $('#clock');
  if (!c) return;
  const now = Date.now(),
    el = d.start ? Math.floor((now - d.start) / 60000) : 0,
    r = d.lastTick ? (now - d.lastTick) / 1000 : -1;
  c.textContent = el + ' min' + (r >= 0 && r < 1800 ? ' · rest ' + mmss(r) : '');
}

let toastT: ReturnType<typeof setTimeout> | undefined;
let toastFn: (() => void) | null = null;

function toast(msg: string, undo?: () => void): void {
  const t = $('#toast') as HTMLElement;
  t.innerHTML = '<span></span>' + (undo ? '<button data-a="undo">Undo</button>' : '');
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

function openSheet(h: string): void {
  // A toast about the last action would cover the sheet's buttons.
  hideToast();
  ($('#sheet-b') as HTMLElement).innerHTML = h;
  const sh = $('#sheet') as HTMLElement;
  if (sh.hidden) {
    sh.hidden = false;
    navTo([...layers(), 'sheet']);
  }
}

function closeSheetUI(): void {
  ($('#sheet') as HTMLElement).hidden = true;
  ($('#sheet-b') as HTMLElement).innerHTML = '';
  st.qd = null;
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
    if (!st.importing) st.importMsg = st.importUrl = '';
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

function addEx(): void {
  const d = gymDraft(),
    inp = $<HTMLInputElement>('#nx'),
    name = inp ? inp.value.trim() : '';
  if (!d) return;
  if (!name) {
    inp?.focus();
    return;
  }
  const def = tplEx(st.coach, d.tpl).find((x) => x[0] === name) ?? null;
  d.ex.push(mkEx(ctx(), name, def, d.tpl));
  keepDraft();
  paintExs();
  if (inp) inp.value = '';
  $('#ex' + (d.ex.length - 1))?.scrollIntoView({ block: 'center' });
}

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
        ? 'Fill in at least one set first.'
        : 'No sets ticked yet. <button class="sm" data-a="saveall">Save every set as done</button>';
    }
    return;
  }
  const ed = d.editing;
  put(s);
  clearDraft();
  leaveScreen('today');
  toast((ed ? 'Changes saved' : lab(s.tpl) + ' saved') + ' · ' + (s.ex ?? []).reduce((a, e) => a + e.sets.length, 0) + ' sets');
}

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
  toast((ed ? 'Changes saved' : 'Run saved') + (r ? ' · ' + mmss(r.sec / r.km) + ' /km' : ''));
}

// Import from Garmin: the Import runs workflow in the repo brings the runs, a sync shows them.

/** A new run form with nothing typed in: it can go when the import brings the run. */
const untouched = (d: RunDraft): boolean => !d.editing && !d.mm && !d.ss && !d.hr && !d.notes.trim() && !d.rpe;

function paintImport(): void {
  const el = $('#imp');
  if (el) el.innerHTML = importInner(el.dataset.w ?? '');
}

async function startImport(): Promise<void> {
  if (st.importing) return;
  st.importing = true;
  st.importBad = false;
  st.importUrl = '';
  st.importMsg = 'Starting the import on GitHub…';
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
    st.importMsg = 'No new run on Garmin yet. Has the watch synced? Try again in a minute.';
    paintImport();
    return;
  }
  st.importMsg = '';
  const d = runDraft();
  if (st.view === 'run' && d && untouched(d)) {
    clearDraft();
    leaveScreen('today');
  } else paintImport();
  toast(r.added.length === 1 ? title(first) + ' run imported' : r.added.length + ' runs imported');
}

function copyExport(): void {
  const t = exportText(st.coach, st.S, today());
  const fallback = () => {
    openSheet(
      `<h2>Copy your log</h2><p>Select all the text below, then copy it.</p><label>Your log<textarea id="exp" rows="12" readonly>${esc(t)}</textarea></label>`,
    );
    const ta = $<HTMLTextAreaElement>('#exp');
    if (ta) {
      ta.focus();
      ta.select();
    }
  };
  try {
    const p = navigator.clipboard?.writeText(t);
    if (p) p.then(() => toast('Log copied as text'), fallback);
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
    settingsMsg('Fill in the repo owner and name.', 'bad');
    return null;
  }
  return { owner, repo, token: typed || svc.store.get<Settings>('settings')?.token || '' };
}

async function saveSettings(): Promise<void> {
  const s = readSettings();
  if (!s) return;
  if (!s.token) {
    settingsMsg('Paste your token first.', 'bad');
    $('#s-token')?.focus();
    return;
  }
  try {
    await svc.store.set('settings', s);
  } catch {
    settingsMsg('Could not save on this phone.', 'bad');
    return;
  }
  const tk = $<HTMLInputElement>('#s-token');
  if (tk) tk.value = '';
  settingsMsg('Saved. Syncing…');
  await svc.sync.run();
  if (st.view !== 'set') return;
  paint();
  const p = svc.sync.problem;
  settingsMsg(p ? p.message : 'Saved and synced.', p ? 'bad' : 'good');
}

async function testSettings(): Promise<void> {
  const s = readSettings();
  if (!s) return;
  if (!s.token) {
    settingsMsg('Paste your token first.', 'bad');
    return;
  }
  settingsMsg('Testing…');
  const r = await testConnection(s);
  settingsMsg(r.text + (r.warn ? ' ' + r.warn : ''), r.ok && !r.warn ? 'good' : 'bad');
}

async function forgetToken(): Promise<void> {
  const s = svc.store.get<Settings>('settings');
  await svc.store.set('settings', { owner: s?.owner ?? '', repo: s?.repo ?? 'training-data', token: '' });
  await svc.sync.run();
  paint();
  toast('Token removed from this phone');
}

// Events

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
    b.textContent = 'Tap again to confirm';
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
      toast('Boxing 20 min logged', () => {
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
      toast('Discarded');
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
    case 'tick':
      if (!g) break;
      if (!tick(g, i, j)) {
        paintEx(i);
        $('#v-' + i + '-' + j)?.focus();
      } else paintEx(i);
      keepDraft();
      break;
    case 'all': {
      if (!g || !ex) break;
      let miss = -1;
      ex.sets.forEach((_s, k) => {
        if (!tick(g, i, k, true) && miss < 0) miss = k;
      });
      paintEx(i);
      keepDraft();
      if (miss >= 0) $('#v-' + i + '-' + miss)?.focus();
      break;
    }
    case 'addset':
      if (ex) {
        addSet(ex);
        paintEx(i);
        keepDraft();
      }
      break;
    case 'subset':
      if (ex && removeSet(ex)) {
        paintEx(i);
        keepDraft();
      }
      break;
    case 'bump':
      if (ex) {
        bump(ex);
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
      toast('Removed ' + ex.name, () => {
        const d = gymDraft();
        if (d) {
          d.ex.splice(i, 0, ex);
          paintExs();
          keepDraft();
        }
      });
      break;
    }
    case 'addex':
      addEx();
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
      b.parentElement?.querySelectorAll<HTMLElement>('.chip').forEach((c) => c.classList.toggle('on', Number(c.dataset.v) === d.rpe));
      keepDraft();
      break;
    }
    case 'discard':
      clearDraft();
      leaveScreen('today');
      toast('Discarded');
      break;
    case 'delete': {
      const d = st.draft;
      if (!d) break;
      const orig = st.S.find((x) => x.id === d.id);
      del(d.id);
      clearDraft();
      leaveScreen('log');
      if (orig)
        toast('Session deleted', () => {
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
      toast(q.edit ? 'Changes saved' : q.tpl + (s.min ? ' ' + s.min + ' min' : '') + ' logged');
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
        toast('Deleted', () => {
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
  }
});

const QUICK_FIELDS = ['date', 'min', 'notes'] as const;
const DRAFT_FIELDS = ['date', 'min', 'notes'] as const;
const RUN_FIELDS = ['reps', 'rm', 'km', 'mm', 'ss', 'hr'] as const;
const isOf = <T extends string>(list: readonly T[], x: string | undefined): x is T => !!x && (list as readonly string[]).includes(x);

document.addEventListener('input', (e) => {
  const t = e.target as HTMLInputElement,
    ds = t.dataset;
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
  } else if (t.id === 'nx') {
    e.preventDefault();
    addEx();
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
  let store: Store;
  try {
    store = await Store.open();
  } catch {
    ($('#main') as HTMLElement).innerHTML =
      '<div class="band"><div class="wrap"><p>Training tracker</p><h1>Storage unavailable</h1></div></div><div class="wrap"><p class="empty">This browser does not let the app save data. Open it in Chrome, outside a private tab.</p></div>';
    return;
  }
  svc.store = store;
  svc.sync = new SyncEngine({ store, onChange: onSync, online: () => navigator.onLine });
  const d = store.get<Draft>('draft');
  if (d && d.id && d.kind) st.draft = d;
  refresh();
  initNav(onBack);
  paint();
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
