// Sync between the phone (Store) and the training-data repo.
// Push: outbox oldest first, PUT/DELETE with the known sha, on 409/422 refetch the sha and retry once.
// Pull: the tree at HEAD, then only blobs whose sha changed, then coach.json.
// A session file on GitHub wins over local data unless the local copy is still in the outbox.

import { parseCoach } from '../core/coach';
import { pl, tr } from '../core/i18n';
import { commitMessage, idFromPath, normalizeSession, serializeSession, sessionPath } from '../core/session';
import type { Session } from '../core/types';
import { GitHub, GitHubError } from './github';
import type { FetchFn } from './github';
import { IMPORT_PATH } from './importer';
import type { OutboxItem, SessionRec, Settings, Store } from './store';

export type ProblemKind = 'notoken' | 'auth' | 'forbidden' | 'notfound' | 'ratelimit' | 'offline' | 'server' | 'other';

export interface Problem {
  kind: ProblemKind;
  /** In the app's language at the time it is read. */
  readonly message: string;
}

/** Problems the user has to fix in Settings or on GitHub; the others fix themselves. */
export const NEEDS_USER: readonly ProblemKind[] = ['notoken', 'auth', 'forbidden', 'notfound'];

const problem = (kind: ProblemKind, text: () => string): Problem => ({
  kind,
  get message() {
    return text();
  },
});

export const NO_TOKEN: Problem = problem('notoken', () =>
  tr(
    'Add your GitHub token in Settings to sync. Sessions stay on this phone until then.',
    'Ajoute ton token GitHub dans Réglages pour synchroniser. Les séances restent sur ce téléphone en attendant.',
  ),
);

/** What coach.json's last sync said, kept on the phone: shown as a warning in the app's language. */
export type CoachNote = { kind: 'missing' } | { kind: 'none' } | { kind: 'error'; error: string; have: boolean };

export function coachNoteText(n: CoachNote | string): string {
  // Before the app had languages, the warning was kept as English text.
  if (typeof n === 'string') return n;
  if (n.kind === 'missing')
    return tr(
      'coach.json is missing from the repo, so the app keeps the last copy.',
      'coach.json n’est plus dans le dépôt : l’app garde la dernière copie.',
    );
  if (n.kind === 'none') return tr('There is no coach.json in the repo yet.', 'Il n’y a pas encore de coach.json dans le dépôt.');
  return n.have
    ? tr(
        `coach.json has an error (${n.error}), so the app keeps using the last good copy.`,
        `coach.json contient une erreur (${n.error}) : l’app garde la dernière copie valide.`,
      )
    : tr(
        `coach.json has an error (${n.error}), so the plan cannot load yet.`,
        `coach.json contient une erreur (${n.error}) : le plan ne peut pas encore se charger.`,
      );
}

const SESSION_RE = /^sessions\/.+\.json$/;
/** A file this phone wrote in the last 2 minutes is trusted over the tree, which can lag right after a write. */
const FRESH_MS = 120_000;

export function problemFor(e: unknown, s: Settings | null): Problem {
  const repo = (): string => (s ? `${s.owner}/${s.repo}` : tr('the repo', 'le dépôt'));
  if (e instanceof GitHubError)
    switch (e.kind) {
      case 'network':
        return problem('offline', () =>
          tr(
            'Offline. Sessions are kept on this phone and sync when the connection is back.',
            'Hors ligne. Les séances sont gardées sur ce téléphone et se synchronisent au retour de la connexion.',
          ),
        );
      case 'auth':
        return problem('auth', () =>
          tr(
            'GitHub rejected the token: it may have expired or been revoked. Paste a new one in Settings. Sessions stay on this phone.',
            'GitHub a refusé le token : il a peut-être expiré ou été révoqué. Colles-en un nouveau dans Réglages. Les séances restent sur ce téléphone.',
          ),
        );
      case 'forbidden':
        return problem('forbidden', () =>
          tr(
            `The token can't write to ${repo()}. Give it Contents: Read and write, then sync again.`,
            `Le token ne peut pas écrire dans ${repo()}. Donne-lui Contents: Read and write, puis relance la synchro.`,
          ),
        );
      case 'notfound':
        return problem('notfound', () =>
          tr(
            `Can't find ${repo()}, or the token has no access to it. Check Settings.`,
            `${repo()} introuvable, ou le token n’y a pas accès. Vérifie les Réglages.`,
          ),
        );
      case 'ratelimit':
        return problem('ratelimit', () =>
          tr('GitHub rate limit reached. Sync resumes later.', 'Limite de requêtes GitHub atteinte. La synchro reprendra plus tard.'),
        );
      case 'server':
        return problem('server', () => tr('GitHub is having trouble. Sync will retry.', 'GitHub a des soucis. La synchro réessaiera.'));
      default:
        return problem('other', () =>
          tr(`Sync failed (HTTP ${e.status}). It will retry.`, `Échec de la synchro (HTTP ${e.status}). Elle réessaiera.`),
        );
    }
  return problem('other', () => tr('Sync failed. It will retry.', 'Échec de la synchro. Elle réessaiera.'));
}

export function ago(ms: number): string {
  if (ms < 45_000) return tr('just now', 'à l’instant');
  const m = Math.round(ms / 60_000);
  if (m < 60) return tr(m + ' min ago', 'il y a ' + m + ' min');
  const h = Math.round(ms / 3_600_000);
  if (h < 36) return tr(h + ' h ago', 'il y a ' + h + ' h');
  const d = Math.round(ms / 86_400_000);
  return tr(d + ' days ago', 'il y a ' + d + ' jours');
}

export const changes = (n: number): string => n + ' ' + pl(n, 'change', 'changes', 'modification', 'modifications');

export interface SyncState {
  busy: boolean;
  pending: number;
  problem: Problem | null;
  lastOk: number | null;
}

/** The quiet sync indicator: "Synced 2 min ago", "3 changes waiting", "Offline"… */
export function statusText(x: SyncState, now: number): string {
  if (x.busy) return tr('Syncing…', 'Synchro…');
  const n = x.pending,
    k = x.problem?.kind,
    waiting = tr(`${n} waiting`, `${n} en attente`);
  if (k === 'notoken') return tr('Not connected', 'Non connecté');
  if (k === 'auth') return tr('Token rejected', 'Token refusé');
  if (k === 'forbidden') return tr('No write access', 'Pas d’accès en écriture');
  if (k === 'notfound') return tr('Repo not found', 'Dépôt introuvable');
  if (k === 'offline') return tr('Offline', 'Hors ligne') + (n ? ' · ' + waiting : '');
  if (k === 'ratelimit') return tr('Rate limited', 'Limite atteinte') + (n ? ' · ' + waiting : '');
  if (n) return tr(changes(n) + ' waiting', waiting);
  if (k) return tr('Sync failed', 'Échec de la synchro');
  return x.lastOk ? tr('Synced ', 'Synchro ') + ago(now - x.lastOk) : tr('Not synced yet', 'Pas encore synchronisé');
}

async function pool<T>(items: T[], n: number, f: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  const worker = async () => {
    while (i < items.length) await f(items[i++] as T);
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
}

export interface SyncDeps {
  store: Store;
  fetchFn?: FetchFn;
  api?: string;
  /** Called whenever sessions, coach or status may have changed. */
  onChange?: () => void;
  online?: () => boolean;
  now?: () => number;
}

export class SyncEngine {
  problem: Problem | null = null;
  private running: Promise<void> | null = null;
  private again = false;

  constructor(private readonly d: SyncDeps) {}

  private now(): number {
    return this.d.now ? this.d.now() : Date.now();
  }

  get busy(): boolean {
    return !!this.running;
  }

  get lastOk(): number | null {
    return this.d.store.get<number>('lastSync') ?? null;
  }

  get pending(): number {
    return this.d.store.outbox.size;
  }

  /** Outbox items GitHub refused even after the retry. */
  get failed(): number {
    return [...this.d.store.outbox.values()].filter((o) => o.err).length;
  }

  get coachWarning(): string | null {
    const n = this.d.store.get<CoachNote | string>('coachWarning');
    return n ? coachNoteText(n) : null;
  }

  settings(): Settings | null {
    const s = this.d.store.get<Settings>('settings');
    return s && s.owner && s.repo && s.token ? s : null;
  }

  status(now: number = this.now()): string {
    return statusText({ busy: this.busy, pending: this.pending, problem: this.problem, lastOk: this.lastOk }, now);
  }

  /** Push the outbox, then pull. Calls during a sync fold into one more pass. */
  run(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.loop().finally(() => {
      this.running = null;
      this.d.onChange?.();
    });
    this.d.onChange?.();
    return this.running;
  }

  private async loop(): Promise<void> {
    do {
      this.again = false;
      const s = this.settings();
      if (!s) {
        this.problem = NO_TOKEN;
        return;
      }
      if (this.d.online && !this.d.online()) {
        this.problem = problemFor(new GitHubError('network', 0, 'offline'), s);
        return;
      }
      const gh = new GitHub(s, this.d.fetchFn, this.d.api);
      try {
        await this.push(gh);
        await this.pull(gh);
        this.problem = null;
        await this.d.store.set('lastSync', this.now());
      } catch (e) {
        this.problem = problemFor(e, s);
      }
      this.d.onChange?.();
    } while (this.again);
  }

  async push(gh: GitHub): Promise<void> {
    const st = this.d.store,
      tried = new Set<string>();
    for (;;) {
      const it = [...st.outbox.values()]
        .filter((x) => !tried.has(x.id + ':' + x.rev))
        .sort((a, b) => a.at - b.at || a.rev - b.rev)[0];
      if (!it) return;
      tried.add(it.id + ':' + it.rev);
      try {
        await this.pushOne(gh, it);
      } catch (e) {
        // A conflict that survives the retry only blocks this item; anything else stops the push.
        if (e instanceof GitHubError && e.kind === 'conflict') await st.markOutbox(it.id, it.rev, e.message);
        else throw e;
      }
    }
  }

  private async pushOne(gh: GitHub, it: OutboxItem): Promise<void> {
    const st = this.d.store,
      rec = st.sessions.get(it.id);
    if (it.op === 'del') {
      if (rec) {
        const msg = commitMessage('Delete', rec.data);
        try {
          await gh.deleteFile(rec.path, msg, rec.sha);
        } catch (e) {
          if (!(e instanceof GitHubError)) throw e;
          if (e.kind === 'conflict') {
            const sha = await gh.fileSha(rec.path);
            if (sha) await gh.deleteFile(rec.path, msg, sha);
          } else if (e.kind !== 'notfound') throw e;
        }
        await st.delRec(it.id);
      }
      await st.finishOutbox(it.id, it.rev);
      return;
    }
    const s: Session | undefined = it.data;
    if (!s) {
      await st.finishOutbox(it.id, it.rev);
      return;
    }
    const path = rec?.path ?? it.path ?? sessionPath(s);
    const text = serializeSession(s),
      msg = commitMessage(rec ? 'Update' : 'Log', s);
    let sha: string;
    try {
      sha = await gh.putFile(path, text, msg, rec?.sha);
    } catch (e) {
      if (!(e instanceof GitHubError) || e.kind !== 'conflict') throw e;
      sha = await gh.putFile(path, text, msg, (await gh.fileSha(path)) ?? undefined);
    }
    await st.putRec({ id: s.id, path, sha, data: s, pushedAt: this.now() });
    await st.finishOutbox(it.id, it.rev);
  }

  async pull(gh: GitHub): Promise<void> {
    const st = this.d.store,
      now = this.now();
    const { entries, truncated } = await gh.tree();
    const tree = new Map(entries.map((e) => [e.path, e.sha]));
    const byPath = new Map([...st.sessions.values()].map((r) => [r.path, r]));
    const bad: Record<string, string> = { ...(st.get<Record<string, string>>('badFiles') ?? {}) };
    const fresh = (r?: SessionRec) => !!r?.pushedAt && now - r.pushedAt < FRESH_MS;
    const todo = entries.filter((e) => {
      if (!SESSION_RE.test(e.path) || bad[e.path] === e.sha) return false;
      const r = byPath.get(e.path);
      return !(r && (r.sha === e.sha || fresh(r)));
    });
    await pool(todo, 6, async (e) => {
      const text = await gh.blobText(e.sha);
      let s: Session | null = null;
      try {
        s = normalizeSession(JSON.parse(text), idFromPath(e.path));
      } catch {
        s = null;
      }
      if (!s) {
        bad[e.path] = e.sha;
        return;
      }
      delete bad[e.path];
      const old = byPath.get(e.path);
      if (old && old.id !== s.id) await st.delRec(old.id);
      await st.putRec({ id: s.id, path: e.path, sha: e.sha, data: s });
    });
    // Files deleted on GitHub. A change still in the outbox is pushed again later.
    if (!truncated) for (const r of [...st.sessions.values()]) if (!tree.has(r.path) && !fresh(r)) await st.delRec(r.id);
    for (const p of Object.keys(bad)) if (!tree.has(p)) delete bad[p];
    await st.set('badFiles', bad);
    // "Import from Garmin" shows only when the repo has the import workflow.
    const importer = tree.has(IMPORT_PATH);
    if (!truncated && st.get<boolean>('importer') !== importer) await st.set('importer', importer);
    await this.pullCoach(gh, tree.get('coach.json'));
  }

  private async pullCoach(gh: GitHub, sha: string | undefined): Promise<void> {
    const st = this.d.store,
      have = !!st.get('coach');
    if (!sha) {
      await st.set('coachWarning', { kind: have ? 'missing' : 'none' } satisfies CoachNote);
      return;
    }
    if (sha === st.get<string>('coachSha')) {
      await st.del('coachBadSha');
      await st.del('coachWarning');
      return;
    }
    if (sha === st.get<string>('coachBadSha')) return;
    const r = parseCoach(await gh.blobText(sha));
    if (r.ok) {
      await st.set('coach', r.raw);
      await st.set('coachSha', sha);
      await st.del('coachBadSha');
      await st.del('coachWarning');
    } else {
      await st.set('coachBadSha', sha);
      await st.set('coachWarning', { kind: 'error', error: r.error, have } satisfies CoachNote);
    }
  }
}

/** Settings → "Test connection": read access, what the repo holds, and a warning if it is public. */
export async function testConnection(
  s: Settings,
  fetchFn?: FetchFn,
  api?: string,
): Promise<{ ok: boolean; text: string; warn?: string }> {
  const gh = new GitHub(s, fetchFn, api);
  try {
    const info = await gh.repoInfo();
    const { entries } = await gh.tree();
    const n = entries.filter((e) => SESSION_RE.test(e.path)).length;
    const coach = entries.some((e) => e.path === 'coach.json');
    const importer = entries.some((e) => e.path === IMPORT_PATH);
    const name = info.fullName || s.owner + '/' + s.repo;
    return {
      ok: true,
      text:
        tr(`Connected to ${name} · `, `Connecté à ${name} · `) +
        n +
        ' ' +
        pl(n, 'session file', 'session files', 'fichier de séance', 'fichiers de séance') +
        ' · ' +
        (coach ? tr('coach.json found', 'coach.json trouvé') : tr('no coach.json yet', 'pas encore de coach.json')) +
        (importer ? tr(' · run import set up', ' · import des courses en place') : ''),
      warn: info.private
        ? undefined
        : tr(
            'This repo is public, so anyone can read your training log. Make it private in its GitHub settings.',
            'Ce dépôt est public : n’importe qui peut lire ton journal d’entraînement. Rends-le privé dans ses réglages GitHub.',
          ),
    };
  } catch (e) {
    return { ok: false, text: problemFor(e, s).message };
  }
}
