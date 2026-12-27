// "Import from Garmin": start the Import runs workflow in the training-data repo, wait for it,
// then sync. The workflow reads new runs from intervals.icu (linked to Garmin Connect) and
// commits them as session files. It may also run on a schedule: that is up to the repo. Its setup
// is in the training-data README, "Runs from your watch".

import { tr } from '../core/i18n';
import type { Session } from '../core/types';
import { GitHub, GitHubError } from './github';
import type { FetchFn, WorkflowRun } from './github';
import type { Settings, Store } from './store';
import type { SyncEngine } from './sync';

export const IMPORT_WORKFLOW = 'import-runs.yml';
/** The app offers the import only when this file is in the repo. */
export const IMPORT_PATH = '.github/workflows/' + IMPORT_WORKFLOW;

export type ImportResult = { ok: true; added: Session[] } | { ok: false; message: string; url?: string };

export interface ImportDeps {
  sync: SyncEngine;
  store: Store;
  fetchFn?: FetchFn;
  api?: string;
  sleep?: (ms: number) => Promise<void>;
  /** Progress text for the button's card. */
  onStep?: (text: string) => void;
}

/** First look after 2 s, then every 3 s, for about 3 minutes. */
const FIRST_MS = 2000;
const POLL_MS = 3000;
const POLLS = 60;

export function importProblem(e: unknown, s: Settings): string {
  if (e instanceof GitHubError)
    switch (e.kind) {
      case 'network':
        return tr('Offline. Try again when the connection is back.', 'Hors ligne. Réessaie quand la connexion sera revenue.');
      case 'auth':
        return tr('GitHub rejected the token: paste a new one in Settings.', 'GitHub a refusé le token : colles-en un nouveau dans Réglages.');
      case 'forbidden':
        return tr(
          `The token can't start the import. On GitHub, give it Actions: Read and write for ${s.repo}, then try again.`,
          `Le token ne peut pas lancer l’import. Sur GitHub, donne-lui Actions: Read and write pour ${s.repo}, puis réessaie.`,
        );
      case 'notfound':
        return tr(
          `There is no Import runs workflow in ${s.owner}/${s.repo}, or the token can't see it.`,
          `Pas de workflow Import runs dans ${s.owner}/${s.repo}, ou le token ne le voit pas.`,
        );
      case 'ratelimit':
        return tr('GitHub rate limit reached. Try again later.', 'Limite de requêtes GitHub atteinte. Réessaie plus tard.');
      default:
        return tr(
          `The import could not start (HTTP ${e.status}). Try again later.`,
          `L’import n’a pas pu démarrer (HTTP ${e.status}). Réessaie plus tard.`,
        );
    }
  return tr('The import could not start. Try again later.', 'L’import n’a pas pu démarrer. Réessaie plus tard.');
}

/** Start the workflow, wait for its run, sync, and return the runs that came in. */
export async function importRuns(d: ImportDeps): Promise<ImportResult> {
  const s = d.sync.settings();
  if (!s) return { ok: false, message: tr('Add your GitHub token in Settings first.', 'Ajoute d’abord ton token GitHub dans Réglages.') };
  const gh = new GitHub(s, d.fetchFn, d.api),
    sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let run: WorkflowRun | null = null;
  try {
    const before = await gh.lastDispatchRun(IMPORT_WORKFLOW);
    const { defaultBranch } = await gh.repoInfo();
    await gh.dispatch(IMPORT_WORKFLOW, defaultBranch);
    d.onStep?.(tr('Importing from Garmin… about a minute.', 'Import depuis Garmin… environ une minute.'));
    for (let i = 0; i < POLLS; i++) {
      await sleep(i ? POLL_MS : FIRST_MS);
      const r = await gh.lastDispatchRun(IMPORT_WORKFLOW);
      if (r && r.id !== before?.id) {
        run = r;
        if (r.status === 'completed') break;
      }
    }
  } catch (e) {
    return { ok: false, message: importProblem(e, s) };
  }
  if (!run || run.status !== 'completed')
    return {
      ok: false,
      message: tr(
        'The import is still running on GitHub. Your runs show up at the next sync.',
        'L’import tourne encore sur GitHub. Tes courses arriveront à la prochaine synchro.',
      ),
      url: run?.url,
    };
  if (run.conclusion !== 'success')
    return {
      ok: false,
      message: tr('The import failed on GitHub. Its log says why.', 'L’import a échoué sur GitHub. Son journal dit pourquoi.'),
      url: run.url,
    };
  d.onStep?.(tr('Syncing…', 'Synchro…'));
  const known = new Set(d.store.merged().map((x) => x.id));
  await d.sync.run();
  if (d.sync.problem) return { ok: false, message: d.sync.problem.message };
  return { ok: true, added: d.store.merged().filter((x) => x.kind === 'run' && !known.has(x.id)) };
}
