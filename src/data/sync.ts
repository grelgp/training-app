// Sync between the phone (Store) and the training-data repo.
// Push: outbox oldest first, PUT/DELETE with the known sha, on 409/422 refetch the sha and retry once.
// Pull: the tree at HEAD, then only blobs whose sha changed, then coach.json.
// A session file on GitHub wins over local data unless the local copy is still in the outbox.

import { parseCoach } from '../core/coach';
import { commitMessage, idFromPath, normalizeSession, serializeSession, sessionPath } from '../core/session';
import type { Session } from '../core/types';
import { GitHub, GitHubError } from './github';
import type { FetchFn } from './github';
import { IMPORT_PATH } from './importer';
import type { OutboxItem, SessionRec, Settings, Store } from './store';

export type ProblemKind = 'notoken' | 'auth' | 'forbidden' | 'notfound' | 'ratelimit' | 'offline' | 'server' | 'other';

export interface Problem {
  kind: ProblemKind;
  message: string;
}

/** Problems the user has to fix in Settings or on GitHub; the others fix themselves. */
export const NEEDS_USER: readonly ProblemKind[] = ['notoken', 'auth', 'forbidden', 'notfound'];

export const NO_TOKEN: Problem = {
  kind: 'notoken',
  message: 'Add your GitHub token in Settings to sync. Sessions stay on this phone until then.',
};

const SESSION_RE = /^sessions\/.+\.json$/;
/** A file this phone wrote in the last 2 minutes is trusted over the tree, which can lag right after a write. */
const FRESH_MS = 120_000;

export function problemFor(e: unknown, s: Settings | null): Problem {
  const repo = s ? `${s.owner}/${s.repo}` : 'the repo';
  if (e instanceof GitHubError)
    switch (e.kind) {
      case 'network':
        return {
          kind: 'offline',
          message: 'Offline. Sessions are kept on this phone and sync when the connection is back.',
        };
      case 'auth':
        return {
          kind: 'auth',
          message:
            'GitHub rejected the token: it may have expired or been revoked. Paste a new one in Settings. Sessions stay on this phone.',
        };
      case 'forbidden':
        return {
          kind: 'forbidden',
          message: `The token can't write to ${repo}. Give it Contents: Read and write, then sync again.`,
        };
      case 'notfound':
        return { kind: 'notfound', message: `Can't find ${repo}, or the token has no access to it. Check Settings.` };
      case 'ratelimit':
        return { kind: 'ratelimit', message: 'GitHub rate limit reached. Sync resumes later.' };
      case 'server':
        return { kind: 'server', message: 'GitHub is having trouble. Sync will retry.' };
      default:
        return { kind: 'other', message: `Sync failed (HTTP ${e.status}). It will retry.` };
    }
  return { kind: 'other', message: 'Sync failed. It will retry.' };
}

export function ago(ms: number): string {
  if (ms < 45_000) return 'just now';
  const m = Math.round(ms / 60_000);
  if (m < 60) return m + ' min ago';
  const h = Math.round(ms / 3_600_000);
  if (h < 36) return h + ' h ago';
  return Math.round(ms / 86_400_000) + ' days ago';
}

export const changes = (n: number): string => n + (n === 1 ? ' change' : ' changes');

export interface SyncState {
  busy: boolean;
  pending: number;
  problem: Problem | null;
  lastOk: number | null;
}

/** The quiet sync indicator: "Synced 2 min ago", "3 changes waiting", "Offline"… */
export function statusText(x: SyncState, now: number): string {
  if (x.busy) return 'Syncing…';
  const n = x.pending,
    k = x.problem?.kind;
  if (k === 'notoken') return 'Not connected';
  if (k === 'auth') return 'Token rejected';
  if (k === 'forbidden') return 'No write access';
  if (k === 'notfound') return 'Repo not found';
  if (k === 'offline') return n ? `Offline · ${n} waiting` : 'Offline';
  if (k === 'ratelimit') return n ? `Rate limited · ${n} waiting` : 'Rate limited';
  if (n) return changes(n) + ' waiting';
  if (k) return 'Sync failed';
  return x.lastOk ? 'Synced ' + ago(now - x.lastOk) : 'Not synced yet';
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
    return this.d.store.get<string>('coachWarning') ?? null;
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
      await st.set(
        'coachWarning',
        have ? 'coach.json is missing from the repo, so the app keeps the last copy.' : 'There is no coach.json in the repo yet.',
      );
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
      await st.set(
        'coachWarning',
        `coach.json has an error (${r.error}), so ${have ? 'the app keeps using the last good copy' : 'the plan cannot load yet'}.`,
      );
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
    return {
      ok: true,
      text: `Connected to ${info.fullName || s.owner + '/' + s.repo} · ${n} session file${n === 1 ? '' : 's'} · ${coach ? 'coach.json found' : 'no coach.json yet'}${importer ? ' · run import set up' : ''}`,
      warn: info.private
        ? undefined
        : 'This repo is public, so anyone can read your training log. Make it private in its GitHub settings.',
    };
  } catch (e) {
    return { ok: false, text: problemFor(e, s).message };
  }
}
