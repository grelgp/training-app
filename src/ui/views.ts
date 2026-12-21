// Screens as HTML strings, ported from the prototype (vToday, vLog, vStats, vEdit, vRun…).
// Every value from data goes through esc().

import { cNext, pkind, planFor, profileText } from '../core/coach';
import { addDays, fmtD, monday, today } from '../core/dates';
import { EXTRA, counts, paceInfo } from '../core/draft';
import type { DEx, GymDraft, QuickDraft, RunDraft } from '../core/draft';
import { fmtMin, fmtSet, lab, mmss, restTxt, summary, title } from '../core/format';
import { goalRows, liftRows, weekHistory } from '../core/progress';
import type { Link } from '../core/theme';
import { READY_CHOICES } from '../core/timer';
import type { Hold } from '../core/timer';
import { KN, TARGET_KINDS } from '../core/types';
import type { Kind, PlanItem, Session } from '../core/types';
import { esc, kgS, num } from '../core/util';
import { NEEDS_USER, changes } from '../data/sync';
import type { Settings } from '../data/store';
import { prefs, st, svc } from './state';

export const RPE = [5, 6, 7, 8, 9, 10];
export const SPORTS = ['Padel', 'Pickleball', 'MTB', 'Other'];

/** The quiet sync indicator in the band. Tap = Sync now. */
export function statusPill(): string {
  const sy = svc.sync,
    t = sy.status(),
    k = sy.problem?.kind;
  const cls = k && NEEDS_USER.includes(k) ? ' alert' : sy.busy ? ' busy' : '';
  return `<button class="pill${cls}" data-a="syncnow" aria-label="${esc(t)}. Tap to sync now">${esc(t)}</button>`;
}

export function matchDone(p: PlanItem, list: Session[]): Session | undefined {
  if (p.t === 'Run') return list.find((s) => s.kind === 'run');
  if (p.t === 'Boxing') return list.find((s) => s.kind === 'box');
  return list.find((s) => s.tpl === p.t);
}

function tiles(): [string, Kind, string][] {
  const t = Object.entries(st.coach.templates)
    .filter(([n]) => n !== 'Free')
    .map(([n, x]): [string, Kind, string] => [n, x.kind, (x.sub.split(',')[0] ?? '').trim() || (x.kind === 'cal' ? 'Calisthenics' : 'Gym')]);
  return [...t, ['Run', 'run', 'Any type'], ['Boxing', 'box', 'Quick log'], ['Other sport', 'oth', 'Padel, MTB…'], ['Free', 'gym', 'Empty']];
}

function setupCard(): string {
  if (svc.sync.settings())
    return `<div class="card coach"><b>Loading your plan</b><p>Your plan and history load at the first sync with GitHub. You can log right away.</p></div>`;
  return `<div class="card coach"><b>Connect your training data</b><p>Add your GitHub token in Settings to load your plan and sync your sessions. You can log right away: everything stays on this phone until then.</p><button class="go wide" data-a="nav" data-v="set">Open Settings</button></div>`;
}

function updateCard(): string {
  return st.updateReady
    ? `<div class="card coach"><b>App update ready</b><p>Reload to use the new version. Unsaved workouts are kept.</p><button class="go wide" data-a="reload">Reload</button></div>`
    : '';
}

export function vToday(): string {
  const t = today(),
    wk = monday(t),
    c = st.coach,
    plan = planFor(c, t),
    S = st.S;
  const week = S.filter((s) => s.date >= wk && s.date <= addDays(wk, 6)),
    todayS = S.filter((s) => s.date === t);
  const head = !st.hasCoach ? 'Training tracker' : plan.length ? plan.map((p) => p.r || p.t).join(' + ') : 'Rest day';
  let h = `<div class="band"><div class="wrap"><div class="bt"><p>${esc(fmtD(t, { weekday: 'long', day: 'numeric', month: 'long' }))}</p>${statusPill()}</div><h1>${esc(head)}</h1><div class="wk">${TARGET_KINDS.map((k) => {
    const n = week.filter((s) => s.kind === k).length,
      g = c.targets[k];
    return `<div class="${g > 0 && n >= g ? 'ok' : ''}"><b>${n}</b>${g > 0 ? '/' + g : ''}<small>${KN[k]} this week</small></div>`;
  }).join('')}</div></div></div><div class="wrap">`;
  h += updateCard();
  const warn = svc.sync.coachWarning;
  if (warn) h += `<p class="warn">${esc(warn)}</p>`;
  if (!st.hasCoach) h += setupCard();
  if (c.msg) h += `<div class="card coach"><b>From Claude</b><p>${esc(c.msg)}</p></div>`;
  if (st.draft) h += resumeCard();
  if (plan.length) h += `<h2 class="sec">Planned today</h2>` + plan.map((p) => planCard(p, todayS)).join('');
  else if (st.hasCoach) h += `<p class="rest">Rest day: walk and mobility. Did something anyway? Log it below.</p>`;
  const extra = todayS.filter((s) => !plan.some((p) => matchDone(p, todayS) === s));
  if (extra.length) h += `<h2 class="sec">${plan.length ? 'Also done today' : 'Done today'}</h2>` + extra.map(doneCard).join('');
  h += `<h2 class="sec">Log something else</h2><div class="grid">${tiles()
    .map(
      ([n, k, sub]) =>
        `<button class="tile k-${k}" data-a="pick" data-t="${esc(n)}"><span class="dot"></span>${esc(lab(n))}<small>${esc(sub)}</small></button>`,
    )
    .join('')}</div>`;
  h += `<h2 class="sec">This week</h2><div class="days">${weekRows(wk, t)}</div></div>`;
  return h;
}

function resumeCard(): string {
  const d = st.draft;
  if (!d) return '';
  let sub: string;
  if (d.kind === 'run') sub = d.type;
  else {
    const [n, t] = counts(d);
    sub = n + ' of ' + t + ' sets done';
  }
  if (d.editing) sub = 'Editing ' + fmtD(d.date) + ' · ' + sub;
  else if (d.start) sub += ' · started ' + new Date(d.start).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return `<div class="card resume"><b>${esc(d.kind === 'run' ? 'Run' : lab(d.tpl))} ${d.editing ? '· unsaved changes' : 'in progress'}</b><small>${esc(sub)}</small>${d.kind !== 'run' && d.rest ? '<small id="rrest" class="tip"></small>' : ''}<div class="row2"><button class="go" data-a="resume">Resume</button><button class="ghost danger" data-a="drop" data-confirm="1">Discard</button></div></div>`;
}

function planCard(p: PlanItem, list: Session[]): string {
  const done = matchDone(p, list);
  if (done) return doneCard(done);
  if (p.t === 'Boxing')
    return `<div class="card plan k-box"><span class="dot"></span><div class="t"><b>Boxing 20 min</b><small>Shadowboxing drills at home</small></div><button class="go" data-a="box20">Log it</button></div>`;
  if (p.t === 'Run') {
    const r = p.r ?? '',
      note = cNext(st.coach, 'Run|' + r)?.note || st.coach.runTypes[r]?.plan || '';
    return `<div class="card plan k-run"><span class="dot"></span><div class="t"><b>${esc(r)} run</b>${note ? `<small>${esc(note)}</small>` : ''}</div><button class="go" data-a="run" data-r="${esc(r)}">Log run</button></div>`;
  }
  const T = st.coach.templates[p.t],
    d = st.draft,
    res = !!d && d.kind !== 'run' && d.tpl === p.t && !d.editing;
  return `<div class="card plan k-${T?.kind ?? 'gym'}"><span class="dot"></span><div class="t"><b>${esc(p.t)}</b><small>${esc(T?.sub ?? '')} · ${T?.ex.length ?? 0} exercises</small></div><button class="go" data-a="start" data-t="${esc(p.t)}">${res ? 'Resume' : 'Start'}</button></div>`;
}

/** A run from the watch comes in without an effort: its card asks for one. */
const needsEffort = (s: Session): boolean => s.kind === 'run' && !!s.watch && !s.rpe;

function doneCard(s: Session): string {
  return `<div class="card plan k-${esc(s.kind)}"><span class="dot"></span><div class="t"><b>${esc(title(s))} · done</b><small>${esc(summary(s))}</small></div><button class="ghost" data-a="open" data-id="${esc(s.id)}">${needsEffort(s) ? 'Add effort' : 'Edit'}</button></div>`;
}

/** Is the run import set up in the repo (its workflow found at the last sync)? */
export const hasImport = (): boolean => svc.store.get<boolean>('importer') === true;

/** The "Import from Garmin" card: on the run screen (`run`) and in Settings (`set`). */
export function importInner(where: string): string {
  const intro =
    where === 'run'
      ? '<b>Ran with your watch?</b><p class="mute">Runs on Garmin Connect come in by themselves every hour. Just finished one? Import it now instead of typing it.</p>'
      : '<p class="mute">Runs on Garmin Connect come in through intervals.icu every hour. Import now to get one you just finished. For this button the token needs Actions: Read and write.</p>';
  return `${intro}<button class="go wide" data-a="import"${st.importing ? ' disabled' : ''}>${st.importing ? 'Importing…' : 'Import from Garmin'}</button>${
    st.importMsg ? `<p class="smsg${st.importBad ? ' bad' : ''}" role="status">${esc(st.importMsg)}</p>` : ''
  }${st.importUrl && !st.importing ? `<a class="ghost wide" href="${esc(st.importUrl)}" target="_blank" rel="noopener">Open it on GitHub</a>` : ''}`;
}

const importCard = (where: 'run' | 'set'): string => `<div class="card imp" id="imp" data-w="${where}">${importInner(where)}</div>`;

/** "From your watch: “Intervals 6x800”, 9.84 km in 46:35." on an imported run being edited. */
function watchLine(id: string): string {
  const w = st.S.find((s) => s.id === id)?.watch as { name?: unknown; km?: unknown; sec?: unknown } | undefined;
  if (!w || typeof w !== 'object') return '';
  const km = typeof w.km === 'number' && w.km > 0 ? w.km + ' km' : '',
    sec = typeof w.sec === 'number' && w.sec > 0 ? mmss(w.sec) : '';
  const what = [typeof w.name === 'string' && w.name ? `“${w.name}”` : '', km && sec ? km + ' in ' + sec : km].filter(Boolean).join(', ');
  return `<p class="planl">From your watch${what ? ': ' + esc(what) : ''}.</p>`;
}

function weekRows(wk: string, t: string): string {
  let h = '';
  for (let i = 0; i < 7; i++) {
    const d = addDays(wk, i),
      ss = st.S.filter((s) => s.date === d),
      todo = planFor(st.coach, d).filter((p) => !matchDone(p, ss));
    h += `<div class="d${d === t ? ' today' : ''}"><span>${esc(fmtD(d, { weekday: 'short', day: 'numeric' }))}</span><span>${ss
      .map((s) => `<span class="tag k-${esc(s.kind)}">${esc(title(s))}</span>`)
      .join('')}${todo
      .map((p) => `<span class="tag todo k-${pkind(st.coach, p)}${d < t ? ' miss' : ''}">${esc(p.r || p.t)}</span>`)
      .join('')}${!ss.length && !todo.length ? '<small>Rest</small>' : ''}</span></div>`;
  }
  return h;
}

export function vLog(): string {
  const S = st.S,
    loading = svc.sync.busy && !svc.sync.lastOk;
  let h = `<div class="band slim"><div class="wrap"><div class="bt"><h1>History</h1>${statusPill()}</div><p>${S.length} session${S.length === 1 ? '' : 's'} logged</p></div></div><div class="wrap">`;
  if (!S.length)
    return (
      h +
      `<p class="empty">${loading ? 'Loading your sessions…' : 'Nothing logged yet. Sessions you save show up here, newest first. Tap one to edit it.'}</p></div>`
    );
  let wk = '';
  for (const s of S.slice(0, st.logLimit)) {
    const w = monday(s.date);
    if (w !== wk) {
      wk = w;
      const ws = S.filter((x) => monday(x.date) === w),
        mins = ws.reduce((a, x) => a + (x.min || 0), 0);
      h += `<div class="wkh"><h2>Week of ${esc(fmtD(w, { day: 'numeric', month: 'short' }))}</h2><small>${ws.length} session${ws.length === 1 ? '' : 's'} · ${fmtMin(mins)}</small></div>`;
    }
    h += `<button class="row k-${esc(s.kind)}" data-a="open" data-id="${esc(s.id)}"><span class="dot"></span><span class="t"><b>${esc(fmtD(s.date))} · ${esc(title(s))}</b><small>${esc(summary(s))}</small></span><span class="r">${s.min ? esc(s.min) + "'" : ''}${s.rpe ? ' · ' + esc(s.rpe) : ''}</span></button>`;
  }
  if (S.length > st.logLimit) h += `<button class="ghost wide" data-a="more">Show older sessions</button>`;
  return h + '</div>';
}

export function vStats(): string {
  const c = st.coach,
    S = st.S,
    G = goalRows(c, S);
  let h = `<div class="band slim"><div class="wrap"><div class="bt"><h1>Progress</h1>${statusPill()}</div><p>Goals, best lifts and how each week went</p></div></div><div class="wrap">`;
  h +=
    `<h2 class="sec">Goals</h2>` +
    (G.length
      ? `<div class="card">${G.map(
          (g) =>
            `<div class="goal"><div class="top"><span>${esc(g.l)}</span><small>${esc(g.g)}</small></div><b>${esc(g.v)}</b>${
              g.p != null ? `<div class="bar"><i style="width:${Math.round(Math.min(1, Math.max(0, g.p)) * 100)}%"></i></div>` : ''
            }<small>${esc(g.c)}</small></div>`,
        ).join('')}</div>`
      : `<p class="mute">Your goals from coach.json show up here.</p>`);
  const lifts = liftRows(c, S);
  h +=
    `<h2 class="sec">Best lifts</h2>` +
    (lifts.length
      ? `<div class="card scroll"><table><thead><tr><th>Lift</th><th>Est. max</th><th>Best set</th><th>Date</th></tr></thead><tbody>${lifts
          .map(
            ({ name, b }) =>
              `<tr><td>${esc(name)}</td><td>${kgS(b.v)} kg</td><td>${esc(fmtSet(b.x, 'reps', 'gym'))}</td><td>${esc(fmtD(b.s.date, { day: 'numeric', month: 'short' }))}</td></tr>`,
          )
          .join('')}</tbody></table></div>`
      : `<p class="mute">Your estimated max for each main lift shows here once you log sets of 12 reps or fewer.</p>`);
  const rows = weekHistory(S, today());
  h += `<h2 class="sec">Sessions per week</h2><div class="card scroll"><table><thead><tr><th>Week of</th>${TARGET_KINDS.map(
    (k) => `<th class="c">${KN[k]}${c.targets[k] ? ` <small>/${c.targets[k]}</small>` : ''}</th>`,
  ).join('')}</tr></thead><tbody>${rows
    .map(
      (r) =>
        `<tr><td>${esc(fmtD(r.w, { day: 'numeric', month: 'short' }))}</td>${TARGET_KINDS.map(
          (k) => `<td class="c${c.targets[k] > 0 && r.n[k] >= c.targets[k] ? ' hit' : ''}">${r.n[k]}</td>`,
        ).join('')}</tr>`,
    )
    .join('')}</tbody></table></div>`;
  h += `<h2 class="sec">Feedback from Claude</h2><p>Ask Claude to review your training: it reads your training-data repo on GitHub, so there is nothing to export. To paste your log somewhere else, copy it as text.</p><button class="go wide" data-a="copy">Copy log as text</button></div>`;
  return h;
}

export const defaultOwner = (): string =>
  location.hostname.endsWith('.github.io') ? (location.hostname.split('.')[0] ?? '') : '';

export function syncCard(): string {
  const sy = svc.sync,
    n = sy.pending,
    f = sy.failed,
    p = sy.problem,
    lines: string[] = [];
  if (p) lines.push(p.message);
  if (n) lines.push(changes(n) + ' waiting to sync.');
  if (f) lines.push(`${f === 1 ? 'One change' : f + ' changes'} could not be saved to GitHub yet. ${f === 1 ? 'It stays' : 'They stay'} on this phone and sync will retry.`);
  if (sy.lastOk)
    lines.push('Last synced ' + new Date(sy.lastOk).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '.');
  const pr = st.hasCoach ? profileText(st.coach.profile) : '';
  if (pr) lines.push('Profile in coach.json: ' + pr + '.');
  if (st.hasCoach && st.coach.updated) lines.push('Plan in coach.json updated ' + fmtD(st.coach.updated, { day: 'numeric', month: 'short', year: 'numeric' }) + '.');
  const w = sy.coachWarning;
  return `<b class="big">${esc(sy.status())}</b>${lines.map((l) => `<p class="mute">${esc(l)}</p>`).join('')}${w ? `<p class="warn">${esc(w)}</p>` : ''}<button class="go wide" data-a="syncnow">Sync now</button>`;
}

export function vSettings(): string {
  const s = svc.store.get<Settings>('settings'),
    saved = !!s?.token;
  let h = `<div class="band slim"><div class="wrap"><div class="bt"><h1>Settings</h1>${statusPill()}</div><p>Sync with your training-data repo on GitHub</p></div></div><div class="wrap">`;
  h += updateCard();
  h += `<h2 class="sec">GitHub</h2><div class="card">
<label>Repo owner<input id="s-owner" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="next" value="${esc(s?.owner || defaultOwner())}" placeholder="Your GitHub username"></label>
<label>Repo name<input id="s-repo" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="next" value="${esc(s?.repo || svc.store.get<Link>('link')?.repo || 'training-data')}"></label>
<label>Token<input id="s-token" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" placeholder="${saved ? 'Saved. Paste a new one to replace it' : 'github_pat_…'}"></label>
<p class="hint">A fine-grained token for this repo only, with Contents: Read and write. It stays on this phone.</p>
<div class="row2"><button class="go" data-a="ssave">Save</button><button class="ghost" data-a="stest">Test connection</button></div>
<p id="s-msg" class="smsg" role="status" hidden></p></div>`;
  h += `<h2 class="sec">Sync</h2><div class="card" id="sync-card">${syncCard()}</div>`;
  if (hasImport()) h += `<h2 class="sec">Runs from your watch</h2>${importCard('set')}`;
  h += `<h2 class="sec">Timers</h2><div class="card" id="tmr-card">${timersCard()}</div>`;
  if (saved) h += `<button class="ghost wide danger" data-a="sforget" data-confirm="1">Remove the token from this phone</button>`;
  h += `<p class="ver">Training tracker ${esc(__APP_VERSION__)}</p></div>`;
  return h;
}

const toggle = (k: string, on: boolean, title: string, sub: string): string =>
  `<button class="tg" role="switch" aria-checked="${on}" data-a="pref" data-k="${k}"><span><b>${title}</b><small>${sub}</small></span><i aria-hidden="true"></i></button>`;

export function timersCard(): string {
  const p = prefs();
  return (
    toggle('rest', p.rest, 'Rest timer', 'Starts when you tick a set, with the rest from your plan') +
    toggle('sound', p.sound, 'Sound', 'Beeps for the last seconds of rests and holds') +
    `<div class="lbl tsep">Get ready before a hold</div><div class="chips">${READY_CHOICES.map(
      (n) => `<button class="chip${p.ready === n ? ' on' : ''}" data-a="pref" data-k="ready" data-v="${n}">${n} s</button>`,
    ).join('')}</div>` +
    `<p class="hint">Timed sets have a &#9654;&#65038; button: it times the hold and fills in the seconds. ${
      // iPhones don't let web apps vibrate, and mute their beeps in Silent mode.
      'vibrate' in navigator ? 'The phone vibrates when a timer ends' : 'Timers beep when they end (turn Silent mode off to hear them)'
    }, and the screen stays on while one runs.</p>`
  );
}

export function exsHtml(d: GymDraft): string {
  return d.ex.map((e, i) => `<section class="card ex" id="ex${i}">${vEx(d, e, i)}</section>`).join('') || '<p class="empty">No exercises yet. Add one below.</p>';
}

export function vEdit(d: GymDraft): string {
  const names = [
    ...new Set([
      ...Object.values(st.coach.templates).flatMap((t) => t.ex.map((e) => e[0])),
      ...EXTRA,
      ...st.S.flatMap((s) => (s.ex || []).map((e) => e.name)),
    ]),
  ].sort();
  return `<header class="ed-h"><div class="wrap"><button class="back" data-a="leave">‹ Back</button><div class="t"><b>${esc(lab(d.tpl))}</b><small id="clock">${d.editing ? 'Editing ' + esc(fmtD(d.date)) : 'Started just now'}</small></div></div></header>
<div class="wrap pb"><div id="exs">${exsHtml(d)}</div>
<div class="card addx"><label for="nx">Add an exercise</label><div class="addr"><input id="nx" list="exl" placeholder="Name, e.g. Dip" autocomplete="off" enterkeyhint="done"><button class="go" data-a="addex">Add</button></div><datalist id="exl">${names.map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist></div></div>
<div class="ed-b"><div id="rest" class="restp" hidden><div class="rbar"><i></i></div><div class="wrap"><div class="t"><small aria-live="polite"></small><b role="timer"></b></div><button class="sm" data-a="radj" data-v="-15" aria-label="15 seconds less">−15</button><button class="sm" data-a="radj" data-v="15" aria-label="15 seconds more">+15</button><button class="sm" data-a="rskip"></button></div></div><div class="wrap"><span id="setc"></span><button class="go" data-a="finish">${d.editing ? 'Save…' : 'Finish'}</button></div></div>`;
}

export function vEx(d: GymDraft, e: DEx, i: number): string {
  const cal = d.kind === 'cal',
    u = e.unit || 'reps',
    // Timed sets get a hold timer, except when editing a saved session.
    tm = u === 'sec' && !d.editing,
    info = [e.target, e.restSec ? 'rest ' + mmss(e.restSec) : e.rest ? restTxt(e.rest) : ''].filter(Boolean).join(' · ');
  return `<div class="ex-h"><div><h3>${esc(e.name)}</h3>${info ? `<small>${esc(info)}</small>` : ''}${e.last ? `<small>Last ${esc(e.last)}</small>` : ''}${e.tip ? `<small class="tip">${esc(e.tip)}</small>` : ''}</div><button class="x" data-a="rmex" data-i="${i}" aria-label="Remove ${esc(e.name)}">×</button></div>
<div class="sh${tm ? ' tm' : ''}"><span>Set</span><span>${cal ? '+kg' : 'kg'}</span><button data-a="unit" data-i="${i}" aria-label="Change unit, now ${u}">${u} ▾</button>${tm ? '<span></span>' : ''}<span></span></div>
${e.sets
  .map(
    (s, j) =>
      `<div class="set${s.done ? ' done' : ''}${tm ? ' tm' : ''}"><span class="n">${j + 1}</span><input id="kg-${i}-${j}" data-f="kg" data-i="${i}" data-j="${j}" inputmode="decimal" enterkeyhint="next" autocomplete="off" value="${esc(s.kg)}" placeholder="${esc(s.hk !== '' ? s.hk : cal ? 'BW' : 'kg')}" aria-label="Set ${j + 1} weight"><input id="v-${i}-${j}" data-f="v" data-i="${i}" data-j="${j}" inputmode="numeric" enterkeyhint="done" autocomplete="off" value="${esc(s.v)}" placeholder="${esc(s.hv !== '' ? s.hv : u)}" aria-label="Set ${j + 1} ${u}">${
        tm ? (s.done ? '<span></span>' : `<button class="tk" data-a="hold" data-i="${i}" data-j="${j}" aria-label="Time set ${j + 1}">&#9654;&#65038;</button>`) : ''
      }<button class="tk" data-a="tick" data-i="${i}" data-j="${j}" aria-pressed="${s.done}" aria-label="Set ${j + 1} done">✓</button></div>`,
  )
  .join('')}
<div class="ex-f"><button class="sm" data-a="addset" data-i="${i}">+ Set</button><button class="sm" data-a="subset" data-i="${i}">− Set</button><span class="sp"></span>${u === 'sec' ? '' : `<button class="sm" data-a="bump" data-i="${i}">+2.5 kg</button>`}<button class="sm strong" data-a="all" data-i="${i}">✓ All</button></div>`;
}

/** The hold timer: main.ts fills in the phase, the digits and the bar as it runs. */
export function holdHtml(h: Hold, e: DEx): string {
  const what =
    h.mode === 'up' ? 'max' + (h.goal ? ' · goal ' + h.goal + ' s' : '') : h.goal + ' s' + (h.sides === 2 ? ' each side' : '');
  return `<div class="wrap"><h2 id="hold-n">${esc(e.name)}</h2><p class="hs">Set ${h.j + 1} of ${e.sets.length} · ${esc(what)}</p>
<p class="hp" aria-live="polite"></p><div class="hd" role="timer"></div><div class="hbar"><i></i></div><p class="hn"></p>
<div class="row2"><button class="ghost" data-a="hcancel">Cancel</button><button class="go" data-a="hgo">Start now</button></div></div>`;
}

/** Date, duration, effort and notes: shared by the finish sheet and the run screen. */
export function fin(d: GymDraft | RunDraft, minPlaceholder = ''): string {
  return `<div class="grid2"><label>Date<input type="date" id="f-date" data-d="date" value="${esc(d.date)}"></label><label>Duration (min)<input id="f-min" data-d="min" inputmode="numeric" value="${esc(d.min)}" placeholder="${esc(minPlaceholder)}"></label></div>
<div class="lbl">Effort <small>(10 = all-out)</small></div><div class="chips">${RPE.map((n) => `<button class="chip${d.rpe === n ? ' on' : ''}" data-a="rpe" data-v="${n}">${n}</button>`).join('')}</div>
<label>Notes<textarea id="f-notes" data-d="notes" rows="2" placeholder="How it felt, any pain, sleep…">${esc(d.notes)}</textarea></label>`;
}

export function finishHtml(d: GymDraft): string {
  const [n, t] = counts(d);
  return `<h2>${d.editing ? 'Save changes' : 'Finish ' + esc(lab(d.tpl))}</h2><p class="mute">${n} of ${t} sets ticked. Unticked sets are not saved.</p>${fin(d)}<div id="warn" class="warn" hidden></div><button class="go wide" data-a="save">${d.editing ? 'Save changes' : 'Save workout'}</button>${
    d.editing
      ? '<button class="ghost wide danger" data-a="delete" data-confirm="1">Delete session</button>'
      : '<button class="ghost wide danger" data-a="discard" data-confirm="1">Discard workout</button>'
  }`;
}

export function vRun(d: RunDraft, minDefault: number): string {
  const P = st.coach.runTypes[d.type],
    iv = d.type === 'Intervals',
    note = cNext(st.coach, 'Run|' + d.type)?.note;
  return `<header class="ed-h"><div class="wrap"><button class="back" data-a="leave">‹ Back</button><div class="t"><b>Run</b><small>${d.editing ? 'Editing ' + esc(fmtD(d.date)) : 'Pace works out as you type'}</small></div></div></header>
<div class="wrap pb">
${d.editing ? watchLine(d.id) : hasImport() ? importCard('run') : ''}
<div class="lbl">Type</div><div class="chips">${Object.keys(st.coach.runTypes)
    .map((r) => `<button class="chip${r === d.type ? ' on' : ''}" data-a="rtype" data-v="${esc(r)}">${esc(r)}</button>`)
    .join('')}</div>
${note ? `<p class="planl tip">Claude: ${esc(note)}</p>` : ''}${P?.plan ? `<p class="planl">${esc(P.plan)}</p>` : ''}
${
  iv
    ? `<div class="grid2"><label>Reps<input id="r-reps" data-r="reps" inputmode="numeric" value="${esc(d.reps)}"></label><label>Rep distance (m)<input id="r-rm" data-r="rm" inputmode="numeric" value="${esc(d.rm)}"></label></div>`
    : `<label>Distance (km)<input id="r-km" data-r="km" inputmode="decimal" value="${esc(d.km)}" placeholder="e.g. 6.2"></label>`
}
<div class="lbl">${iv ? 'Average time per rep' : 'Time'}</div>
<div class="time"><label>Min<input id="r-mm" data-r="mm" inputmode="numeric" value="${esc(d.mm)}"></label><span>:</span><label>Sec<input id="r-ss" data-r="ss" inputmode="numeric" value="${esc(d.ss)}"></label></div>
<div class="pace" id="pace">${paceHtml(d)}</div>
<label>Average heart rate (optional)<input id="r-hr" data-r="hr" inputmode="numeric" value="${esc(d.hr)}" placeholder="bpm"></label>
${fin(d, String(minDefault))}
<p id="warn" class="warn" hidden></p>
<button class="go wide" data-a="saverun">${d.editing ? 'Save changes' : 'Save run'}</button>
${d.editing ? `<button class="ghost wide danger" data-a="delete" data-confirm="1">Delete run</button>` : `<button class="ghost wide danger" data-a="discard" data-confirm="1">Discard</button>`}
</div>`;
}

export function paceHtml(d: RunDraft): string {
  const iv = d.type === 'Intervals',
    r = paceInfo(st.coach, d);
  if (!r)
    return `<span class="mute">–:–</span> <span class="u">/km</span><small>Enter ${iv ? 'rep distance and time per rep' : 'distance and time'} to see your pace</small>`;
  return `${mmss(r.p)} <span class="u">/km</span>${r.msg ? `<small>${esc(r.msg)}</small>` : ''}`;
}

export function quickHtml(q: QuickDraft): string {
  const box = q.kind === 'box';
  return `<h2>${box ? 'Boxing' : 'Other sport'}</h2>
${box ? '' : `<div class="chips">${SPORTS.map((s) => `<button class="chip${q.tpl === s ? ' on' : ''}" data-a="qsport" data-v="${esc(s)}">${esc(s)}</button>`).join('')}</div>`}
<div class="lbl">Minutes</div><div class="chips">${[15, 20, 30, 45, 60, 90].map((m) => `<button class="chip${num(q.min) === m ? ' on' : ''}" data-a="qmin" data-v="${m}">${m}</button>`).join('')}</div>
<div class="lbl">Effort <small>(optional, 10 = all-out)</small></div><div class="chips">${RPE.map((n) => `<button class="chip${q.rpe === n ? ' on' : ''}" data-a="qrpe" data-v="${n}">${n}</button>`).join('')}</div>
<div class="grid2"><label>Date<input type="date" id="q-date" data-q="date" value="${esc(q.date)}"></label><label>Minutes<input id="q-min" data-q="min" inputmode="numeric" value="${esc(q.min)}"></label></div>
<label>Notes<textarea id="q-notes" data-q="notes" rows="2" placeholder="${box ? 'What you worked on: jab, footwork, guard…' : 'How it went'}">${esc(q.notes)}</textarea></label>
<button class="go wide" data-a="qsave">${q.edit ? 'Save changes' : 'Save'}</button>${q.edit ? '<button class="ghost wide danger" data-a="qdel" data-confirm="1">Delete</button>' : ''}`;
}

export function conflictHtml(): string {
  const d = st.draft;
  if (!d) return '';
  return `<h2>Unfinished ${esc(d.kind === 'run' ? 'run' : lab(d.tpl))}</h2><p>${d.editing ? 'You have unsaved changes to a past session.' : 'You started this and have not saved it yet.'}</p><button class="go wide" data-a="cres">Resume it</button><button class="ghost wide danger" data-a="cnew" data-confirm="1">Discard it and go on</button>`;
}
