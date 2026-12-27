// Screens as HTML strings, ported from the prototype (vToday, vLog, vStats, vEdit, vRun…).
// Every value from data goes through esc().

import { cNext, pkind, planFor, profileText } from '../core/coach';
import { addDays, fmtD, monday, today } from '../core/dates';
import { blockOf, blocks, counts, isSuperset, paceInfo, roundDone, roundOf, rounds } from '../core/draft';
import type { DEx, GymDraft, QuickDraft, RunDraft } from '../core/draft';
import { bw, fmtMin, fmtSet, kindName, lab, mmss, ratingLine, restTxt, runLabel, runName, setsLine, summary, title, unitName } from '../core/format';
import { LANGS, LANG_NAMES, dec, lang, locale, pl, tr } from '../core/i18n';
import { allNames, findDef, lastDone, newName, pickGroups, sameName, searchNames } from '../core/picker';
import type { PickGroup } from '../core/picker';
import { goalRows, liftRows, weekHistory } from '../core/progress';
import type { Link } from '../core/theme';
import { DEFAULT_REST, READY_CHOICES, TONES, VOLUME_STEP, parseRest, restOwner } from '../core/timer';
import type { Tone } from '../core/timer';
import type { Hold } from '../core/timer';
import { TARGET_KINDS } from '../core/types';
import type { Kind, PlanItem, Session } from '../core/types';
import { esc, kgS, num } from '../core/util';
import { watchOf } from '../core/watch';
import type { Lap } from '../core/watch';
import { NEEDS_USER, changes } from '../data/sync';
import type { Settings } from '../data/store';
import { prefs, st, svc } from './state';
import type { Pick, TimerPrefs } from './state';

export const RPE = [5, 6, 7, 8, 9, 10];
export const SPORTS = ['Padel', 'Pickleball', 'MTB', 'Other'];

/** The quiet sync indicator in the band. Tap = Sync now. */
export function statusPill(): string {
  const sy = svc.sync,
    t = sy.status(),
    k = sy.problem?.kind;
  const cls = k && NEEDS_USER.includes(k) ? ' alert' : sy.busy ? ' busy' : '';
  return `<button class="pill${cls}" data-a="syncnow" aria-label="${esc(pillLabel(t))}">${esc(t)}</button>`;
}

/** The sync pill's spoken label. */
export const pillLabel = (status: string): string => status + tr('. Tap to sync now', '. Touche pour synchroniser');

/** The app's name: the band before there is a plan, the version line, the window title. */
export const appName = (): string => tr('Training tracker', 'Suivi d’entraînement');

/** A plan item's name: a template, "Boxing", or a run type. */
const planName = (p: PlanItem): string => (p.t === 'Run' && p.r ? runName(p.r) : lab(p.t));

export function matchDone(p: PlanItem, list: Session[]): Session | undefined {
  if (p.t === 'Run') return list.find((s) => s.kind === 'run');
  if (p.t === 'Boxing') return list.find((s) => s.kind === 'box');
  return list.find((s) => s.tpl === p.t);
}

function tiles(): [string, Kind, string][] {
  const t = Object.entries(st.coach.templates)
    .filter(([n]) => n !== 'Free')
    .map(([n, x]): [string, Kind, string] => [
      n,
      x.kind,
      (x.sub.split(',')[0] ?? '').trim() || (x.kind === 'cal' ? tr('Calisthenics', 'Callisthénie') : tr('Gym', 'Muscu')),
    ]);
  return [
    ...t,
    ['Run', 'run', tr('Any type', 'Tous types')],
    ['Boxing', 'box', tr('Quick log', 'Saisie rapide')],
    ['Other sport', 'oth', tr('Padel, MTB…', 'Padel, VTT…')],
    ['Free', 'gym', tr('Empty', 'Vide')],
  ];
}

function setupCard(): string {
  if (svc.sync.settings())
    return `<div class="card coach"><b>${tr('Loading your plan', 'Chargement de ton plan')}</b><p>${tr(
      'Your plan and history load at the first sync with GitHub. You can log right away.',
      'Ton plan et ton historique se chargent à la première synchro avec GitHub. Tu peux déjà noter tes séances.',
    )}</p></div>`;
  return `<div class="card coach"><b>${tr('Connect your training data', 'Connecte tes données d’entraînement')}</b><p>${tr(
    'Add your GitHub token in Settings to load your plan and sync your sessions. You can log right away: everything stays on this phone until then.',
    'Ajoute ton token GitHub dans Réglages pour charger ton plan et synchroniser tes séances. Tu peux déjà noter tes séances : tout reste sur ce téléphone en attendant.',
  )}</p><button class="go wide" data-a="nav" data-v="set">${tr('Open Settings', 'Ouvrir les Réglages')}</button></div>`;
}

function updateCard(): string {
  return st.updateReady
    ? `<div class="card coach"><b>${tr('App update ready', 'Mise à jour prête')}</b><p>${tr(
        'Reload to use the new version. Unsaved workouts are kept.',
        'Recharge pour passer à la nouvelle version. Les séances en cours sont gardées.',
      )}</p><button class="go wide" data-a="reload">${tr('Reload', 'Recharger')}</button></div>`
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
  const head = !st.hasCoach ? appName() : plan.length ? plan.map(planName).join(' + ') : tr('Rest day', 'Jour de repos');
  let h = `<div class="band"><div class="wrap"><div class="bt"><p>${esc(fmtD(t, { weekday: 'long', day: 'numeric', month: 'long' }))}</p>${statusPill()}</div><h1>${esc(head)}</h1><div class="wk">${TARGET_KINDS.map((k) => {
    const n = week.filter((s) => s.kind === k).length,
      g = c.targets[k];
    return `<div class="${g > 0 && n >= g ? 'ok' : ''}"><b>${n}</b>${g > 0 ? '/' + g : ''}<small>${kindName(k)} ${tr('this week', 'cette semaine')}</small></div>`;
  }).join('')}</div></div></div><div class="wrap">`;
  h += updateCard();
  const warn = svc.sync.coachWarning;
  if (warn) h += `<p class="warn">${esc(warn)}</p>`;
  if (!st.hasCoach) h += setupCard();
  if (c.msg) h += `<div class="card coach"><b>${tr('From Claude', 'Le mot de Claude')}</b><p>${esc(c.msg)}</p></div>`;
  if (st.draft) h += resumeCard();
  if (plan.length) h += `<h2 class="sec">${tr('Planned today', 'Prévu aujourd’hui')}</h2>` + plan.map((p) => planCard(p, todayS)).join('');
  else if (st.hasCoach)
    h += `<p class="rest">${tr(
      'Rest day: walk and mobility. Did something anyway? Log it below.',
      'Jour de repos : marche et mobilité. Tu as quand même bougé ? Note-le ci-dessous.',
    )}</p>`;
  const extra = todayS.filter((s) => !plan.some((p) => matchDone(p, todayS) === s));
  if (extra.length)
    h +=
      `<h2 class="sec">${plan.length ? tr('Also done today', 'Aussi fait aujourd’hui') : tr('Done today', 'Fait aujourd’hui')}</h2>` +
      extra.map(doneCard).join('');
  h += `<h2 class="sec">${tr('Log something else', 'Noter autre chose')}</h2><div class="grid">${tiles()
    .map(
      ([n, k, sub]) =>
        `<button class="tile k-${k}" data-a="pick" data-t="${esc(n)}"><span class="dot"></span>${esc(lab(n))}<small>${esc(sub)}</small></button>`,
    )
    .join('')}</div>`;
  h += `<h2 class="sec">${tr('This week', 'Cette semaine')}</h2><div class="days">${weekRows(wk, t)}</div></div>`;
  return h;
}

function resumeCard(): string {
  const d = st.draft;
  if (!d) return '';
  let sub: string;
  if (d.kind === 'run') sub = runName(d.type);
  else {
    const [n, t] = counts(d);
    sub = setsDone(n, t);
  }
  if (d.editing) sub = editing(d.date) + ' · ' + sub;
  else if (d.start)
    sub += tr(' · started ', ' · commencée à ') + new Date(d.start).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  return `<div class="card resume"><b>${esc(lab(d.kind === 'run' ? 'Run' : d.tpl))} ${d.editing ? tr('· unsaved changes', '· modifs non enregistrées') : tr('in progress', 'en cours')}</b><small>${esc(sub)}</small>${d.kind !== 'run' && d.rest ? '<small id="rrest" class="tip"></small>' : ''}<div class="row2"><button class="go" data-a="resume">${tr('Resume', 'Reprendre')}</button><button class="ghost danger" data-a="drop" data-confirm="1">${tr('Discard', 'Abandonner')}</button></div></div>`;
}

/** "3 of 11 sets done", on the resume card and the workout bar. */
export const setsDone = (n: number, t: number): string =>
  tr(n + ' of ' + t + ' sets done', n + ' ' + pl(n, '', '', 'série faite', 'séries faites') + ' sur ' + t);

/** "Editing Wed 16 Dec": a saved session open for changes. */
const editing = (date: string): string => tr('Editing ', 'Modification du ') + fmtD(date);

/** "Rest 1:30 · Bench press" on Today, "Rest · Bench press" on the workout screen. */
export function restLine(name: string, time: string, over: boolean): string {
  if (over) return tr('Rest over · ', 'Repos fini · ') + name;
  return tr('Rest ', 'Repos ') + (time ? time + ' · ' : '· ') + name;
}

function planCard(p: PlanItem, list: Session[]): string {
  const done = matchDone(p, list);
  if (done) return doneCard(done);
  if (p.t === 'Boxing')
    return `<div class="card plan k-box"><span class="dot"></span><div class="t"><b>${lab('Boxing')} 20 min</b><small>${tr(
      'Shadowboxing drills at home',
      'Shadow boxing à la maison',
    )}</small></div><button class="go" data-a="box20">${tr('Log it', 'Noter')}</button></div>`;
  if (p.t === 'Run') {
    const r = p.r ?? '',
      note = cNext(st.coach, 'Run|' + r)?.note || st.coach.runTypes[r]?.plan || '';
    return `<div class="card plan k-run${hasImport() ? ' two' : ''}"><span class="dot"></span><div class="t"><b>${esc(runLabel(r))}</b>${note ? `<small>${esc(note)}</small>` : ''}</div>${
      hasImport()
        ? `<div class="pimp" data-imp="plan" data-r="${esc(r)}">${importInner('plan', r)}</div>`
        : `<button class="go" data-a="run" data-r="${esc(r)}">${tr('Log run', 'Noter')}</button>`
    }</div>`;
  }
  const T = st.coach.templates[p.t],
    d = st.draft,
    res = !!d && d.kind !== 'run' && d.tpl === p.t && !d.editing;
  const nx = T?.ex.length ?? 0;
  return `<div class="card plan k-${T?.kind ?? 'gym'}"><span class="dot"></span><div class="t"><b>${esc(lab(p.t))}</b><small>${esc(T?.sub ?? '')} · ${nx} ${pl(nx, 'exercise', 'exercises', 'exercice', 'exercices')}</small></div><button class="go" data-a="start" data-t="${esc(p.t)}">${res ? tr('Resume', 'Reprendre') : tr('Start', 'Commencer')}</button></div>`;
}

/** A run from the watch comes in without an effort: its card asks for one. */
const needsEffort = (s: Session): boolean => s.kind === 'run' && !!s.watch && !s.rpe;

function doneCard(s: Session): string {
  return `<div class="card plan k-${esc(s.kind)}"><span class="dot"></span><div class="t"><b>${esc(title(s))} · ${tr('done', 'fait')}</b><small>${esc(summary(s))}</small></div><button class="ghost" data-a="open" data-id="${esc(s.id)}">${needsEffort(s) ? tr('Add effort', 'Noter l’effort') : tr('Edit', 'Modifier')}</button></div>`;
}

/** Is the run import set up in the repo (its workflow found at the last sync)? */
export const hasImport = (): boolean => svc.store.get<boolean>('importer') === true;

/**
 * "Import from Garmin": on the planned run on Today (`plan`, next to the button that logs a run of
 * type `r` by hand), and as a card on the run screen (`run`) and in Settings (`set`).
 */
export function importInner(where: string, r = ''): string {
  const off = st.importing ? ' disabled' : '',
    label = st.importing ? tr('Importing…', 'Import en cours…') : tr('Import from Garmin', 'Importer depuis Garmin');
  const status =
    (st.importMsg ? `<p class="smsg${st.importBad ? ' bad' : ''}" role="status">${esc(st.importMsg)}</p>` : '') +
    (st.importUrl && !st.importing
      ? `<a class="ghost wide" href="${esc(st.importUrl)}" target="_blank" rel="noopener">${tr('Open it on GitHub', 'Ouvrir sur GitHub')}</a>`
      : '');
  if (where === 'plan')
    return `<div class="row2"><button class="go" data-a="import"${off}>${label}</button><button class="ghost" data-a="run" data-r="${esc(r)}">${tr('Log run', 'Noter')}</button></div>${status}`;
  const intro =
    where === 'run'
      ? `<b>${tr('Ran with your watch?', 'Couru avec ta montre ?')}</b><p class="mute">${tr(
          'Import it from Garmin Connect instead of typing it.',
          'Importe ta course depuis Garmin Connect au lieu de la saisir.',
        )}</p>`
      : `<p class="mute">${tr(
          'This brings in the new runs of the last 14 days from Garmin Connect, through intervals.icu. For this button the token needs Actions: Read and write.',
          'Ce bouton récupère les nouvelles courses des 14 derniers jours sur Garmin Connect, via intervals.icu. Pour ce bouton, le token doit avoir Actions: Read and write.',
        )}</p>`;
  return `${intro}<button class="go wide" data-a="import"${off}>${label}</button>${status}`;
}

const importCard = (where: 'run' | 'set'): string => `<div class="card imp" id="imp" data-imp="${where}">${importInner(where)}</div>`;

/**
 * On an imported run being edited: "From your watch: “Intervals 6x800”, 9.84 km in 46:35.", then
 * heart rate, cadence and climb, and the laps folded away so the effort stays close.
 */
function watchCard(id: string): string {
  const w = watchOf(st.S.find((s) => s.id === id));
  if (!w) return '';
  const km = w.km ? dec(w.km) + ' km' : '',
    name = w.name ? tr(`“${w.name}”`, `« ${w.name} »`) : '',
    what = [name, km && w.sec ? km + tr(' in ', ' en ') + mmss(w.sec) : km].filter(Boolean).join(', ');
  const stats = (
    [
      [w.hr, tr('Avg HR', 'FC moy.')],
      [w.hrMax, tr('Max HR', 'FC max')],
      [w.cad, tr('Steps/min', 'Pas/min')],
      [w.up, tr('Climb (m)', 'D+ (m)')],
      [w.down, tr('Descent (m)', 'D− (m)')],
    ] as [number | undefined, string][]
  ).filter(([v]) => v !== undefined);
  return `<p class="planl">${tr('From your watch', 'Depuis ta montre')}${what ? tr(': ', ' : ') + esc(what) : ''}.</p>${
    stats.length ? `<div class="wst">${stats.map(([v, l]) => `<div><b>${Math.round(v ?? 0)}</b><small>${l}</small></div>`).join('')}</div>` : ''
  }${lapsTable(w.laps)}`;
}

/** The laps as the watch cut them; a column only when a lap has it (no climb on a treadmill). */
function lapsTable(laps: Lap[]): string {
  if (!laps.length) return '';
  const whole = (v: number | undefined): string => (v === undefined ? '–' : String(Math.round(v))),
    signed = (v: number | undefined): string => (v === undefined ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(Math.round(v)));
  const cols = (
    [
      ['Distance', (l) => Math.round(l.m) + ' m', true],
      [tr('Pace', 'Allure'), (l) => mmss(l.sec / (l.m / 1000)), true],
      [tr('HR', 'FC'), (l) => whole(l.hr), laps.some((l) => l.hr !== undefined)],
      ['Max', (l) => whole(l.hrMax), laps.some((l) => l.hrMax !== undefined)],
      [tr('Steps', 'Pas'), (l) => whole(l.cad), laps.some((l) => l.cad !== undefined)],
      [tr('Elev.', 'Dén.'), (l) => signed(l.net), laps.some((l) => l.net !== undefined)],
    ] as [string, (l: Lap) => string, boolean][]
  ).filter(([, , on]) => on);
  const net = laps.some((l) => l.net !== undefined);
  return `<details class="laps"><summary>${tr('Laps', 'Tours')} (${laps.length})</summary><div class="card scroll"><table><thead><tr>${cols
    .map(([h]) => `<th>${h}</th>`)
    .join('')}</tr></thead><tbody>${laps
    .map((l) => `<tr>${cols.map(([, f]) => `<td>${f(l)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div>${
    net
      ? `<p class="planl">${tr('Elev.: metres between the start and the end of the lap.', 'Dén. : mètres entre le début et la fin du tour.')}</p>`
      : ''
  }</details>`;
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
      .map((p) => `<span class="tag todo k-${pkind(st.coach, p)}${d < t ? ' miss' : ''}">${esc(planName(p))}</span>`)
      .join('')}${!ss.length && !todo.length ? `<small>${tr('Rest', 'Repos')}</small>` : ''}</span></div>`;
  }
  return h;
}

export function vLog(): string {
  const S = st.S,
    loading = svc.sync.busy && !svc.sync.lastOk;
  let h = `<div class="band slim"><div class="wrap"><div class="bt"><h1>${tr('History', 'Historique')}</h1>${statusPill()}</div><p>${S.length} ${pl(
    S.length,
    'session logged',
    'sessions logged',
    'séance enregistrée',
    'séances enregistrées',
  )}</p></div></div><div class="wrap">`;
  if (!S.length)
    return (
      h +
      `<p class="empty">${
        loading
          ? tr('Loading your sessions…', 'Chargement de tes séances…')
          : tr(
              'Nothing logged yet. Sessions you save show up here, newest first. Tap one to edit it.',
              'Rien pour l’instant. Les séances enregistrées s’affichent ici, les plus récentes d’abord. Touches-en une pour la modifier.',
            )
      }</p></div>`
    );
  let wk = '';
  for (const s of S.slice(0, st.logLimit)) {
    const w = monday(s.date);
    if (w !== wk) {
      wk = w;
      const ws = S.filter((x) => monday(x.date) === w),
        mins = ws.reduce((a, x) => a + (x.min || 0), 0);
      h += `<div class="wkh"><h2>${tr('Week of ', 'Semaine du ')}${esc(fmtD(w, { day: 'numeric', month: 'short' }))}</h2><small>${ws.length} ${pl(ws.length, 'session', 'sessions', 'séance', 'séances')} · ${fmtMin(mins)}</small></div>`;
    }
    h += `<button class="row k-${esc(s.kind)}" data-a="open" data-id="${esc(s.id)}"><span class="dot"></span><span class="t"><b>${esc(fmtD(s.date))} · ${esc(title(s))}</b><small>${esc(summary(s))}</small></span><span class="r">${s.min ? esc(s.min) + "'" : ''}${s.rpe ? ' · ' + esc(s.rpe) : ''}</span></button>`;
  }
  if (S.length > st.logLimit) h += `<button class="ghost wide" data-a="more">${tr('Show older sessions', 'Voir les séances plus anciennes')}</button>`;
  return h + '</div>';
}

export function vStats(): string {
  const c = st.coach,
    S = st.S,
    G = goalRows(c, S);
  let h = `<div class="band slim"><div class="wrap"><div class="bt"><h1>${tr('Progress', 'Progrès')}</h1>${statusPill()}</div><p>${tr(
    'Goals, best lifts and how each week went',
    'Objectifs, meilleures charges et bilan de chaque semaine',
  )}</p></div></div><div class="wrap">`;
  h +=
    `<h2 class="sec">${tr('Goals', 'Objectifs')}</h2>` +
    (G.length
      ? `<div class="card">${G.map(
          (g) =>
            `<div class="goal"><div class="top"><span>${esc(g.l)}</span><small>${esc(g.g)}</small></div><b>${esc(g.v)}</b>${
              g.p != null ? `<div class="bar"><i style="width:${Math.round(Math.min(1, Math.max(0, g.p)) * 100)}%"></i></div>` : ''
            }<small>${esc(g.c)}</small></div>`,
        ).join('')}</div>`
      : `<p class="mute">${tr('Your goals from coach.json show up here.', 'Tes objectifs de coach.json s’affichent ici.')}</p>`);
  const lifts = liftRows(c, S);
  h +=
    `<h2 class="sec">${tr('Best lifts', 'Meilleures charges')}</h2>` +
    (lifts.length
      ? `<div class="card scroll"><table><thead><tr><th>${tr('Lift', 'Exercice')}</th><th>${tr('Est. max', 'Max estimé')}</th><th>${tr(
          'Best set',
          'Meilleure série',
        )}</th><th>Date</th></tr></thead><tbody>${lifts
          .map(
            ({ name, b }) =>
              `<tr><td>${esc(name)}</td><td>${kgS(b.v)} kg</td><td>${esc(fmtSet(b.x, 'reps', 'gym'))}</td><td>${esc(fmtD(b.s.date, { day: 'numeric', month: 'short' }))}</td></tr>`,
          )
          .join('')}</tbody></table></div>`
      : `<p class="mute">${tr(
          'Your estimated max for each main lift shows here once you log sets of 12 reps or fewer.',
          'Ton max estimé pour chaque mouvement principal s’affiche ici dès que tu notes des séries de 12 rép. ou moins.',
        )}</p>`);
  const rows = weekHistory(S, today());
  h += `<h2 class="sec">${tr('Sessions per week', 'Séances par semaine')}</h2><div class="card scroll"><table><thead><tr><th>${tr(
    'Week of',
    'Semaine du',
  )}</th>${TARGET_KINDS.map(
    (k) => `<th class="c">${kindName(k)}${c.targets[k] ? ` <small>/${c.targets[k]}</small>` : ''}</th>`,
  ).join('')}</tr></thead><tbody>${rows
    .map(
      (r) =>
        `<tr><td>${esc(fmtD(r.w, { day: 'numeric', month: 'short' }))}</td>${TARGET_KINDS.map(
          (k) => `<td class="c${c.targets[k] > 0 && r.n[k] >= c.targets[k] ? ' hit' : ''}">${r.n[k]}</td>`,
        ).join('')}</tr>`,
    )
    .join('')}</tbody></table></div>`;
  h += `<h2 class="sec">${tr('Feedback from Claude', 'L’avis de Claude')}</h2><p>${tr(
    'Ask Claude to review your training: it reads your training-data repo on GitHub, so there is nothing to export. To paste your log somewhere else, copy it as text.',
    'Demande à Claude de faire le point sur ton entraînement : il lit ton dépôt training-data sur GitHub, donc rien à exporter. Pour coller ton journal ailleurs, copie-le en texte.',
  )}</p><button class="go wide" data-a="copy">${tr('Copy log as text', 'Copier le journal en texte')}</button></div>`;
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
  if (n) lines.push(changes(n) + tr(' waiting to sync.', ' en attente de synchro.'));
  if (f)
    lines.push(
      f === 1
        ? tr(
            'One change could not be saved to GitHub yet. It stays on this phone and sync will retry.',
            'Une modification n’a pas encore pu être enregistrée sur GitHub. Elle reste sur ce téléphone et la synchro réessaiera.',
          )
        : tr(
            `${f} changes could not be saved to GitHub yet. They stay on this phone and sync will retry.`,
            `${f} modifications n’ont pas encore pu être enregistrées sur GitHub. Elles restent sur ce téléphone et la synchro réessaiera.`,
          ),
    );
  if (sy.lastOk)
    lines.push(
      tr('Last synced ', 'Dernière synchro : ') +
        new Date(sy.lastOk).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) +
        '.',
    );
  const pr = st.hasCoach ? profileText(st.coach.profile) : '';
  if (pr) lines.push(tr('Profile in coach.json: ', 'Profil dans coach.json : ') + pr + '.');
  if (st.hasCoach && st.coach.updated)
    lines.push(
      tr('Plan in coach.json updated ', 'Plan de coach.json mis à jour le ') +
        fmtD(st.coach.updated, { day: 'numeric', month: 'short', year: 'numeric' }) +
        '.',
    );
  const w = sy.coachWarning;
  return `<b class="big">${esc(sy.status())}</b>${lines.map((l) => `<p class="mute">${esc(l)}</p>`).join('')}${w ? `<p class="warn">${esc(w)}</p>` : ''}<button class="go wide" data-a="syncnow">${tr('Sync now', 'Synchroniser')}</button>`;
}

export function vSettings(): string {
  const s = svc.store.get<Settings>('settings'),
    saved = !!s?.token;
  let h = `<div class="band slim"><div class="wrap"><div class="bt"><h1>${tr('Settings', 'Réglages')}</h1>${statusPill()}</div><p>${tr(
    'Sync with your training-data repo on GitHub',
    'Synchro avec ton dépôt training-data sur GitHub',
  )}</p></div></div><div class="wrap">`;
  h += updateCard();
  h += `<h2 class="sec">GitHub</h2><div class="card">
<label>${tr('Repo owner', 'Propriétaire du dépôt')}<input id="s-owner" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="next" value="${esc(s?.owner || defaultOwner())}" placeholder="${tr('Your GitHub username', 'Ton nom d’utilisateur GitHub')}"></label>
<label>${tr('Repo name', 'Nom du dépôt')}<input id="s-repo" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="next" value="${esc(s?.repo || svc.store.get<Link>('link')?.repo || 'training-data')}"></label>
<label>Token<input id="s-token" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" placeholder="${saved ? tr('Saved. Paste a new one to replace it', 'Enregistré. Colles-en un autre') : 'github_pat_…'}"></label>
<p class="hint">${tr(
    'A fine-grained token for this repo only, with Contents: Read and write. It stays on this phone.',
    'Un token fine-grained pour ce dépôt uniquement, avec Contents: Read and write. Il reste sur ce téléphone.',
  )}</p>
<div class="row2"><button class="go" data-a="ssave">${tr('Save', 'Enregistrer')}</button><button class="ghost" data-a="stest">${tr('Test connection', 'Tester la connexion')}</button></div>
<p id="s-msg" class="smsg" role="status" hidden></p></div>`;
  h += `<h2 class="sec">${tr('Sync', 'Synchro')}</h2><div class="card" id="sync-card">${syncCard()}</div>`;
  if (hasImport()) h += `<h2 class="sec">${tr('Runs from your watch', 'Courses de ta montre')}</h2>${importCard('set')}`;
  h += `<h2 class="sec">${tr('Timers', 'Minuteurs')}</h2><div class="card" id="tmr-card">${timersCard()}</div>`;
  h += `<h2 class="sec">${tr('Language', 'Langue')}</h2><div class="card"><div class="chips" role="radiogroup" aria-label="${tr('Language', 'Langue')}">${LANGS.map(
    (l) =>
      `<button class="chip${lang() === l ? ' on' : ''}" role="radio" aria-checked="${lang() === l}" lang="${l}" data-a="lang" data-v="${l}">${LANG_NAMES[l]}</button>`,
  ).join('')}</div><p class="hint">${tr(
    'For the app only: your plan, notes and exercise names stay as they are in coach.json.',
    'Pour l’app seulement : ton plan, tes notes et les noms d’exercices restent tels qu’ils sont dans coach.json.',
  )}</p></div>`;
  if (saved)
    h += `<button class="ghost wide danger" data-a="sforget" data-confirm="1">${tr('Remove the token from this phone', 'Retirer le token de ce téléphone')}</button>`;
  h += `<p class="ver">${appName()} ${esc(__APP_VERSION__)}</p></div>`;
  return h;
}

const toggle = (k: string, on: boolean, title: string, sub: string): string =>
  `<button class="tg" role="switch" aria-checked="${on}" data-a="pref" data-k="${k}"><span><b>${title}</b><small>${sub}</small></span><i aria-hidden="true"></i></button>`;

const toneName = (t: Tone): string =>
  t === 'soft' ? tr('Soft', 'Doux') : t === 'sharp' ? tr('Sharp', 'Perçant') : tr('Classic', 'Classique');

const percent = (n: number): string => tr(`${n}%`, `${n}\u00a0%`);

/** The volume and the choice of beeps, under the Sound switch while it is on. */
const soundRows = (p: TimerPrefs): string =>
  `<div class="snd"><label for="t-vol">Volume<output id="t-volv" for="t-vol">${percent(p.volume)}</output></label><input id="t-vol" type="range" min="${VOLUME_STEP}" max="100" step="${VOLUME_STEP}" value="${p.volume}" aria-valuetext="${percent(p.volume)}" style="--v:${p.volume}">` +
  `<div class="chips" role="radiogroup" aria-label="${tr('Type of beep', 'Type de bip')}">${TONES.map(
    (t) =>
      `<button class="chip${p.tone === t ? ' on' : ''}" role="radio" aria-checked="${p.tone === t}" data-a="pref" data-k="tone" data-v="${t}">${toneName(t)}</button>`,
  ).join('')}</div><p class="hint">${tr(
    'Tap a sound to hear it. Sharp is the easiest to hear over music. The volume also depends on your phone’s media volume.',
    'Touche un son pour l’écouter. Perçant s’entend le mieux par-dessus la musique. Le volume dépend aussi de celui des médias du téléphone.',
  )}</p></div>`;

/** Show the slider's value while it moves. */
export function paintVolume(t: HTMLInputElement): void {
  const s = percent(Number(t.value)),
    o = document.getElementById('t-volv');
  t.style.setProperty('--v', t.value);
  t.setAttribute('aria-valuetext', s);
  if (o) o.textContent = s;
}

export function timersCard(): string {
  const p = prefs();
  return (
    toggle(
      'rest',
      p.rest,
      tr('Rest timer', 'Minuteur de repos'),
      tr('Starts when you tick a set, with the rest from your plan', 'Démarre quand tu coches une série, avec le repos de ton plan'),
    ) +
    toggle(
      'sound',
      p.sound,
      tr('Sound', 'Son'),
      tr('Beeps for the last seconds of rests and holds', 'Bips pour les dernières secondes des repos et des maintiens'),
    ) +
    (p.sound ? soundRows(p) : '') +
    // Android needs no such choice: its beeps go on in the background, over the music.
    (p.sound && 'audioSession' in navigator
      ? toggle(
          'bg',
          p.bg,
          tr('Sound in the background', 'Son en arrière-plan'),
          tr(
            'Beeps with the screen locked or in another app, but stops your music during timers',
            'Bipe écran verrouillé ou dans une autre app, mais coupe ta musique pendant les minuteurs',
          ),
        )
      : '') +
    `<div class="lbl tsep">${tr('Get ready before a hold', 'Préparation avant un maintien')}</div><div class="chips">${READY_CHOICES.map(
      (n) => `<button class="chip${p.ready === n ? ' on' : ''}" data-a="pref" data-k="ready" data-v="${n}">${n} s</button>`,
    ).join('')}</div>` +
    `<p class="hint">${
      // iPhones don't let web apps vibrate, and mute their beeps in Silent mode.
      'vibrate' in navigator
        ? tr(
            'Timed sets have a &#9654;&#65038; button: it times the hold and fills in the seconds. The phone vibrates when a timer ends, and the screen stays on while one runs.',
            'Les séries chronométrées ont un bouton &#9654;&#65038; : il chronomètre le maintien et remplit les secondes. Le téléphone vibre à la fin d’un minuteur, et l’écran reste allumé pendant qu’il tourne.',
          )
        : tr(
            'Timed sets have a &#9654;&#65038; button: it times the hold and fills in the seconds. Timers beep when they end (turn Silent mode off to hear them), and the screen stays on while one runs.',
            'Les séries chronométrées ont un bouton &#9654;&#65038; : il chronomètre le maintien et remplit les secondes. Les minuteurs bipent à la fin (désactive le mode silencieux pour les entendre), et l’écran reste allumé pendant qu’ils tournent.',
          )
    }</p>`
  );
}

export function exsHtml(d: GymDraft): string {
  return (
    blocks(d)
      .map((b) => `<section class="card ex${b.length > 1 ? ' ss' : ''}" id="ex${b[0]}">${vBlock(d, b)}</section>`)
      .join('') ||
    `<p class="empty">${tr('No exercises yet. Add one below.', 'Pas encore d’exercice. Ajoutes-en un ci-dessous.')}</p>`
  );
}

export function vEdit(d: GymDraft): string {
  return `<header class="ed-h"><div class="wrap">${back()}<div class="t"><b>${esc(lab(d.tpl))}</b><small id="clock">${d.editing ? esc(editing(d.date)) : tr('Started just now', 'Commencée à l’instant')}</small></div></div></header>
<div class="wrap pb"><div id="exs">${exsHtml(d)}</div>
<button class="addb" data-a="pkopen">+ ${tr('Add an exercise', 'Ajouter un exercice')}</button></div>
<div class="ed-b"><div id="rest" class="restp" hidden><div class="rbar"><i></i></div><div class="wrap"><div class="t"><small aria-live="polite"></small><b role="timer"></b></div><button class="sm" data-a="radj" data-v="-15" aria-label="${tr('15 seconds less', '15 secondes de moins')}">−15</button><button class="sm" data-a="radj" data-v="15" aria-label="${tr('15 seconds more', '15 secondes de plus')}">+15</button><button class="sm" data-a="rskip"></button></div></div><div class="wrap"><span id="setc"></span><button class="go" data-a="finish">${d.editing ? tr('Save…', 'Enregistrer…') : tr('Finish', 'Terminer')}</button></div></div>`;
}

// The exercise picker: a full-screen sheet over the workout. A search, the groups (recent, each
// template, others, all) as chips, the names as rows to tick, several at once, and a button that
// adds them. A name typed that matches nothing becomes a new exercise.

/** The group shown: the one chosen, else the first. */
export const pickGroup = (p: Pick, groups: PickGroup[]): PickGroup =>
  groups.find((g) => g.id === p.grp) ?? (groups[0] as PickGroup);

export function pickerHtml(p: Pick, d: GymDraft): string {
  return `<div class="pk-h"><div class="pk-t"><button class="back" data-a="pkclose">‹ ${tr('Back', 'Retour')}</button><h2 id="pk-n">${tr('Add exercises', 'Ajouter des exercices')}</h2></div>
<div class="pk-q"><input id="pk-q" type="search" value="${esc(p.q)}" placeholder="${tr('Search, or type a new name', 'Cherche, ou tape un nouveau nom')}" aria-label="${tr('Search exercises', 'Chercher un exercice')}" autocomplete="off" autocapitalize="sentences" spellcheck="false" enterkeyhint="done"><button id="pk-x" class="pk-x" data-a="pkclr" aria-label="${tr('Clear the search', 'Effacer la recherche')}"${p.q ? '' : ' hidden'}>×</button></div>
<div id="pk-g" class="pk-g scroll"${p.q.trim() ? ' hidden' : ''}>${pickChips(p)}</div></div>
<div id="pk-l" class="pk-l">${pickList(p, d)}</div>
<div id="pk-f" class="pk-f">${pickFoot(p)}</div>`;
}

export function pickChips(p: Pick): string {
  const groups = pickGroups(st.coach, st.S, p.made),
    on = pickGroup(p, groups).id;
  return groups
    .map((g) => `<button class="chip${g.id === on ? ' on' : ''}" data-a="pkgrp" data-v="${esc(g.id)}" aria-pressed="${g.id === on}">${esc(g.label)}</button>`)
    .join('');
}

/** The search's results and the row that creates a new exercise, or the group's names. */
export function pickList(p: Pick, d: GymDraft): string {
  const inWk = new Set(d.ex.map((e) => e.name)),
    last = lastDone(st.S, d.id);
  const row = (n: string): string => {
    const on = p.sel.includes(n),
      l = last.get(n),
      f = l ? null : findDef(st.coach, n, d.tpl),
      sub = [
        inWk.has(n) ? tr('In this workout', 'Déjà dans la séance') : '',
        l
          ? fmtD(l.s.date, { day: 'numeric', month: 'short' }) + ' · ' + setsLine(l.e, l.s.kind)
          : f
            ? f.def[1] + ' × ' + f.def[2] + ' · ' + lab(f.tpl)
            : '',
      ]
        .filter(Boolean)
        .join(' · ');
    return `<button class="pkr${on ? ' on' : ''}" data-a="pksel" data-n="${esc(n)}" aria-pressed="${on}"><span class="t"><b>${esc(n)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span><span class="ck" aria-hidden="true">✓</span></button>`;
  };
  if (!p.q.trim()) return pickGroup(p, pickGroups(st.coach, st.S, p.made)).names.map(row).join('');
  const all = allNames(st.coach, st.S, p.made),
    hits = searchNames(all, p.q);
  let h = hits.map(row).join('');
  if (!hits.length) h += `<p class="empty">${tr('No exercise found.', 'Aucun exercice trouvé.')}</p>`;
  if (!sameName(all, p.q) && newName(p.q))
    h += `<button class="pkr new" data-a="pknew"><span class="t"><b>${tr('+ Create “', '+ Créer « ')}${esc(newName(p.q))}${tr('”', ' »')}</b><small>${tr(
      'A new exercise',
      'Un nouvel exercice',
    )}</small></span></button>`;
  return h;
}

export function pickFoot(p: Pick): string {
  const n = p.sel.length;
  if (!n)
    return `<p class="pk-s mute">${tr('Tap the exercises to pick them, several at once if you like.', 'Touche les exercices pour les choisir, plusieurs à la fois si tu veux.')}</p>`;
  return `<p class="pk-s">${esc(p.sel.join(', '))}</p><button class="go wide" data-a="pkadd">${tr('Add ', 'Ajouter ')}${n} ${pl(n, 'exercise', 'exercises', 'exercice', 'exercices')}</button>`;
}

const back = (): string => `<button class="back" data-a="leave">‹ ${tr('Back', 'Retour')}</button>`;

/** The label of the rest panel's last button: Skip while the rest runs, OK once it is over. */
export const skipLabel = (over: boolean): string => (over ? 'OK' : tr('Skip', 'Passer'));

/** The name, target, last time and Claude's note, with × to remove it. `tag` is its letter in a superset. */
function exHead(e: DEx, i: number, info: string, tag = ''): string {
  return `<div class="ex-h"><div><h3>${tag ? `<span class="ltr">${tag}</span> ` : ''}${esc(e.name)}</h3>${info ? `<small>${esc(info)}</small>` : ''}${e.last ? `<small>${tr('Last', 'Dernière fois')} ${esc(e.last)}</small>` : ''}${e.tip ? `<small class="tip">${esc(e.tip)}</small>` : ''}</div><button class="x" data-a="rmex" data-i="${i}" aria-label="${tr('Remove', 'Retirer')} ${esc(e.name)}">×</button></div>`;
}

/** Timed sets get a hold timer, except when editing a saved session. */
const hasHold = (d: GymDraft, e: DEx): boolean => e.unit === 'sec' && !d.editing;

/**
 * The weight and count fields of set j, and its ▶ (or the gap it leaves) when `tm`. `what` names
 * the set for screen readers.
 */
function setFields(d: GymDraft, e: DEx, i: number, j: number, tm: boolean, what: string): string {
  const s = e.sets[j];
  if (!s) return '';
  const un = unitName(e.unit),
    f = (k: 'kg' | 'v', value: string, hint: string, mode: string, key: string, name: string): string =>
      `<input id="${k}-${i}-${j}" data-f="${k}" data-i="${i}" data-j="${j}" inputmode="${mode}" enterkeyhint="${key}" autocomplete="off" value="${esc(value)}" placeholder="${esc(hint)}" aria-label="${esc(what)} ${name}">`;
  return (
    f('kg', s.kg, s.hk !== '' ? s.hk : d.kind === 'cal' ? bw() : 'kg', 'decimal', 'next', tr('weight', 'poids')) +
    f('v', s.v, s.hv !== '' ? s.hv : un, 'numeric', 'done', un) +
    (!tm
      ? ''
      : s.done || !hasHold(d, e)
        ? '<span></span>'
        : `<button class="tk" data-a="hold" data-i="${i}" data-j="${j}" aria-label="${tr('Time:', 'Chronométrer :')} ${esc(what)}">&#9654;&#65038;</button>`)
  );
}

const kgHead = (d: GymDraft): string => (d.kind === 'cal' ? '+kg' : 'kg');
const allBtn = (i: number): string => `<span class="sp"></span><button class="sm strong" data-a="all" data-i="${i}">✓ ${tr('All', 'Tout')}</button>`;

/** The rest after an exercise, or after a superset's round, as shown: the length set with − and +, or the template's. */
function restInfo(e: DEx): string {
  if (e.restSec) return tr('rest ', 'repos ') + mmss(e.restSec);
  return isSuperset(e.rest) && !parseRest(e.rest) ? tr('rest ', 'repos ') + mmss(DEFAULT_REST) : e.rest ? restTxt(e.rest) : '';
}

/** One block of the workout: an exercise, or a superset. */
export function vBlock(d: GymDraft, b: number[]): string {
  return b.length > 1 ? vSuper(d, b) : vEx(d, d.ex[b[0] as number] as DEx, b[0] as number);
}

function vEx(d: GymDraft, e: DEx, i: number): string {
  const tm = hasHold(d, e),
    un = unitName(e.unit),
    set = tr('Set', 'Série'),
    // The first exercise of a superset split during the workout can put it back together.
    split = e.apart && blockOf(d, i, true)[0] === i && blockOf(d, i, true).length > 1;
  return `${split ? `<div class="ss-h"><b>${tr('Superset, split', 'Superset séparé')}</b><button class="sm" data-a="ssjoin" data-i="${i}">${tr('Put back', 'Regrouper')}</button></div>` : ''}${exHead(e, i, [e.target, restInfo(e)].filter(Boolean).join(' · '))}
<div class="sh${tm ? ' tm' : ''}"><span>${set}</span><span>${kgHead(d)}</span><button data-a="unit" data-i="${i}" aria-label="${tr('Change unit, now', 'Changer d’unité, actuellement')} ${un}">${un} ▾</button>${tm ? '<span></span>' : ''}<span></span></div>
${e.sets
  .map(
    (s, j) =>
      `<div class="set${s.done ? ' done' : ''}${tm ? ' tm' : ''}"><span class="n">${j + 1}</span>${setFields(d, e, i, j, tm, set + ' ' + (j + 1))}<button class="tk" data-a="tick" data-i="${i}" data-j="${j}" aria-pressed="${s.done}" aria-label="${set} ${j + 1} ${tr('done', 'faite')}">✓</button></div>`,
  )
  .join('')}
<div class="ex-f"><button class="sm" data-a="addset" data-i="${i}">+ ${set}</button><button class="sm" data-a="subset" data-i="${i}">− ${set}</button>${allBtn(i)}</div>
${rateRow(e, i)}`;
}

/** A superset: its exercises (A, B…), then rounds with one set of each, one ✓ for the round and one rest. */
function vSuper(d: GymDraft, b: number[]): string {
  const i = b[0] as number,
    exs = b.map((k) => d.ex[k] as DEx),
    tm = exs.some((e) => hasHold(d, e)),
    round = tr('Round', 'Tour'),
    tag = (k: number): string => String.fromCharCode(65 + b.indexOf(k)),
    units = [...new Set(exs.map((e) => unitName(e.unit)))].join(' / ');
  let rows = '';
  for (let j = 0; j < rounds(d, b); j++) {
    const done = roundDone(d, i, j);
    rows += `<div class="rnd${done ? ' done' : ''}"><span class="n">${j + 1}</span><div class="rs">${roundOf(d, i, j)
      .map((k) => {
        const e = d.ex[k] as DEx;
        return `<div class="set${e.sets[j]?.done ? ' done' : ''}${tm ? ' tm' : ''}"><span class="ltr">${tag(k)}</span>${setFields(d, e, k, j, tm, `${e.name}, ${round.toLowerCase()} ${j + 1},`)}</div>`;
      })
      .join('')}</div><button class="tk" data-a="round" data-i="${i}" data-j="${j}" aria-pressed="${done}" aria-label="${round} ${j + 1} ${tr('done', 'fait')}">✓</button></div>`;
  }
  return `<div class="ss-h"><div><b>Superset</b><small>${esc([tr('back to back', 'enchaînés'), restInfo(restOwner(d, b))].filter(Boolean).join(', '))}</small></div><button class="sm" data-a="sssplit" data-i="${i}">${tr('Split', 'Séparer')}</button></div>
${b.map((k) => exHead(d.ex[k] as DEx, k, (d.ex[k] as DEx).target, tag(k))).join('')}
<div class="rnd rnd-h"><span>${round}</span><div class="set${tm ? ' tm' : ''}"><span></span><span>${kgHead(d)}</span><span>${units}</span>${tm ? '<span></span>' : ''}</div><span></span></div>
${rows}
<div class="ex-f"><button class="sm" data-a="addset" data-i="${i}">+ ${round}</button><button class="sm" data-a="subset" data-i="${i}">− ${round}</button>${allBtn(i)}</div>
${b.map((k) => rateRow(d.ex[k] as DEx, k, tag(k))).join('')}`;
}

/** Efforts offered per exercise: finer than the session's, since one exercise is easier to judge. */
export const EX_RPE = [5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10];

/** An exercise's optional effort and note: a line that opens the choices, and shows them once closed. */
function rateRow(e: DEx, i: number, tag = ''): string {
  const t = ratingLine(e),
    // Every set is done and nothing noted yet: the moment to do it.
    ask = !t && e.sets.every((s) => s.done);
  return `<div class="rate"><button class="rate-b${t ? ' has' : ask ? ' ask' : ''}" data-a="rate" data-i="${i}" aria-expanded="${!!e.rate}"${tag ? ` aria-label="${esc(e.name)} : ${esc(t || rateName())}"` : ''}>${tag ? `<span class="ltr">${tag}</span>` : ''}<span class="t">${esc(!e.rate && t ? t.charAt(0).toUpperCase() + t.slice(1) : rateName())}</span><i aria-hidden="true">${e.rate ? '−' : '+'}</i></button>${
    e.rate
      ? `<div class="chips r5">${EX_RPE.map((n) => `<button class="chip${e.rpe === n ? ' on' : ''}" data-a="xrpe" data-i="${i}" data-v="${n}" aria-pressed="${e.rpe === n}" aria-label="Effort ${dec(n)}">${dec(n)}</button>`).join('')}</div>
<label>Note<textarea id="xn-${i}" data-xn="${i}" rows="2" placeholder="${tr('How it felt, any pain, machine setting…', 'Ressenti, douleur, réglage de la machine…')}">${esc(e.notes ?? '')}</textarea></label>`
      : ''
  }</div>`;
}

const rateName = (): string => tr('Effort and note', 'Effort et note');

/** The hold timer: main.ts fills in the phase, the digits and the bar as it runs. */
export function holdHtml(h: Hold, e: DEx): string {
  const what =
    h.mode === 'up'
      ? 'max' + (h.goal ? tr(' · goal ', ' · objectif ') + h.goal + ' s' : '')
      : h.goal + ' s' + (h.sides === 2 ? tr(' each side', ' de chaque côté') : '');
  return `<div class="wrap"><h2 id="hold-n">${esc(e.name)}</h2><p class="hs">${tr('Set ', 'Série ')}${h.j + 1}${tr(' of ', ' sur ')}${e.sets.length} · ${esc(what)}</p>
<p class="hp" aria-live="polite"></p><div class="hd" role="timer"></div><div class="hbar"><i></i></div><p class="hn"></p>
<div class="row2"><button class="ghost" data-a="hcancel">${tr('Cancel', 'Annuler')}</button><button class="go" data-a="hgo">${startNow()}</button></div></div>`;
}

export const startNow = (): string => tr('Start now', 'Démarrer');

/** Date, duration, effort and notes: shared by the finish sheet and the run screen. */
export function fin(d: GymDraft | RunDraft, minPlaceholder = ''): string {
  return `<div class="grid2"><label>Date<input type="date" id="f-date" data-d="date" value="${esc(d.date)}"></label><label>${tr('Duration (min)', 'Durée (min)')}<input id="f-min" data-d="min" inputmode="numeric" value="${esc(d.min)}" placeholder="${esc(minPlaceholder)}"></label></div>
<div class="lbl">Effort <small>${tr('(10 = all-out)', '(10 = à fond)')}</small></div><div class="chips">${RPE.map((n) => `<button class="chip${d.rpe === n ? ' on' : ''}" data-a="rpe" data-v="${n}">${n}</button>`).join('')}</div>
<label>Notes<textarea id="f-notes" data-d="notes" rows="2" placeholder="${tr('How it felt, any pain, sleep…', 'Ressenti, douleurs, sommeil…')}">${esc(d.notes)}</textarea></label>`;
}

export function finishHtml(d: GymDraft): string {
  const [n, t] = counts(d);
  return `<h2>${d.editing ? saveChanges() : tr('Finish ', 'Terminer ') + esc(lab(d.tpl))}</h2><p class="mute">${tr(
    `${n} of ${t} sets ticked. Unticked sets are not saved.`,
    `${n} ${pl(n, '', '', 'série cochée', 'séries cochées')} sur ${t}. Les séries non cochées ne sont pas enregistrées.`,
  )}</p>${fin(d)}<div id="warn" class="warn" hidden></div><button class="go wide" data-a="save">${d.editing ? saveChanges() : tr('Save workout', 'Enregistrer la séance')}</button>${
    d.editing
      ? `<button class="ghost wide danger" data-a="delete" data-confirm="1">${tr('Delete session', 'Supprimer la séance')}</button>`
      : `<button class="ghost wide danger" data-a="discard" data-confirm="1">${tr('Discard workout', 'Abandonner la séance')}</button>`
  }`;
}

const saveChanges = (): string => tr('Save changes', 'Enregistrer les modifications');

export function vRun(d: RunDraft, minDefault: number): string {
  const P = st.coach.runTypes[d.type],
    iv = d.type === 'Intervals',
    note = cNext(st.coach, 'Run|' + d.type)?.note;
  return `<header class="ed-h"><div class="wrap">${back()}<div class="t"><b>${lab('Run')}</b><small>${d.editing ? esc(editing(d.date)) : tr('Pace works out as you type', 'L’allure se calcule pendant la saisie')}</small></div></div></header>
<div class="wrap pb">
${d.editing ? watchCard(d.id) : hasImport() ? importCard('run') : ''}
<div class="lbl">Type</div><div class="chips">${Object.keys(st.coach.runTypes)
    .map((r) => `<button class="chip${r === d.type ? ' on' : ''}" data-a="rtype" data-v="${esc(r)}">${esc(runName(r))}</button>`)
    .join('')}</div>
${note ? `<p class="planl tip">${tr('Claude: ', 'Claude : ')}${esc(note)}</p>` : ''}${P?.plan ? `<p class="planl">${esc(P.plan)}</p>` : ''}
${
  iv
    ? `<div class="grid2"><label>${tr('Reps', 'Répétitions')}<input id="r-reps" data-r="reps" inputmode="numeric" value="${esc(d.reps)}"></label><label>${tr('Rep distance (m)', 'Distance par rép. (m)')}<input id="r-rm" data-r="rm" inputmode="numeric" value="${esc(d.rm)}"></label></div>`
    : `<label>Distance (km)<input id="r-km" data-r="km" inputmode="decimal" value="${esc(d.km)}" placeholder="${tr('e.g. 6.2', 'ex. 6,2')}"></label>`
}
<div class="lbl">${iv ? tr('Average time per rep', 'Temps moyen par rép.') : tr('Time', 'Temps')}</div>
<div class="time"><label>Min<input id="r-mm" data-r="mm" inputmode="numeric" value="${esc(d.mm)}"></label><span>:</span><label>Sec<input id="r-ss" data-r="ss" inputmode="numeric" value="${esc(d.ss)}"></label></div>
<div class="pace" id="pace">${paceHtml(d)}</div>
<label>${tr('Average heart rate (optional)', 'Fréquence cardiaque moyenne (facultatif)')}<input id="r-hr" data-r="hr" inputmode="numeric" value="${esc(d.hr)}" placeholder="bpm"></label>
${fin(d, String(minDefault))}
<p id="warn" class="warn" hidden></p>
<button class="go wide" data-a="saverun">${d.editing ? saveChanges() : tr('Save run', 'Enregistrer la course')}</button>
${d.editing ? `<button class="ghost wide danger" data-a="delete" data-confirm="1">${tr('Delete run', 'Supprimer la course')}</button>` : `<button class="ghost wide danger" data-a="discard" data-confirm="1">${tr('Discard', 'Abandonner')}</button>`}
</div>`;
}

export function paceHtml(d: RunDraft): string {
  const iv = d.type === 'Intervals',
    r = paceInfo(st.coach, d);
  if (!r)
    return `<span class="mute">–:–</span> <span class="u">/km</span><small>${
      iv
        ? tr('Enter rep distance and time per rep to see your pace', 'Saisis la distance et le temps par rép. pour voir ton allure')
        : tr('Enter distance and time to see your pace', 'Saisis la distance et le temps pour voir ton allure')
    }</small>`;
  return `${mmss(r.p)} <span class="u">/km</span>${r.msg ? `<small>${esc(r.msg)}</small>` : ''}`;
}

export function quickHtml(q: QuickDraft): string {
  const box = q.kind === 'box';
  return `<h2>${lab(box ? 'Boxing' : 'Other sport')}</h2>
${box ? '' : `<div class="chips">${SPORTS.map((s) => `<button class="chip${q.tpl === s ? ' on' : ''}" data-a="qsport" data-v="${esc(s)}">${esc(lab(s))}</button>`).join('')}</div>`}
<div class="lbl">Minutes</div><div class="chips">${[15, 20, 30, 45, 60, 90].map((m) => `<button class="chip${num(q.min) === m ? ' on' : ''}" data-a="qmin" data-v="${m}">${m}</button>`).join('')}</div>
<div class="lbl">Effort <small>${tr('(optional, 10 = all-out)', '(facultatif, 10 = à fond)')}</small></div><div class="chips">${RPE.map((n) => `<button class="chip${q.rpe === n ? ' on' : ''}" data-a="qrpe" data-v="${n}">${n}</button>`).join('')}</div>
<div class="grid2"><label>Date<input type="date" id="q-date" data-q="date" value="${esc(q.date)}"></label><label>Minutes<input id="q-min" data-q="min" inputmode="numeric" value="${esc(q.min)}"></label></div>
<label>Notes<textarea id="q-notes" data-q="notes" rows="2" placeholder="${box ? tr('What you worked on: jab, footwork, guard…', 'Ce que tu as travaillé : jab, jeu de jambes, garde…') : tr('How it went', 'Comment ça s’est passé')}">${esc(q.notes)}</textarea></label>
<button class="go wide" data-a="qsave">${q.edit ? saveChanges() : tr('Save', 'Enregistrer')}</button>${q.edit ? `<button class="ghost wide danger" data-a="qdel" data-confirm="1">${tr('Delete', 'Supprimer')}</button>` : ''}`;
}

export function conflictHtml(): string {
  const d = st.draft;
  if (!d) return '';
  const head =
    d.kind === 'run' ? tr('Unfinished run', 'Course non terminée') : tr('Unfinished ', 'Séance non terminée : ') + esc(lab(d.tpl));
  return `<h2>${head}</h2><p>${
    d.editing
      ? tr('You have unsaved changes to a past session.', 'Tu as des modifications non enregistrées sur une séance passée.')
      : tr('You started this and have not saved it yet.', 'Tu l’as commencée sans l’enregistrer.')
  }</p><button class="go wide" data-a="cres">${tr('Resume it', 'La reprendre')}</button><button class="ghost wide danger" data-a="cnew" data-confirm="1">${tr(
    'Discard it and go on',
    'L’abandonner et continuer',
  )}</button>`;
}
