// Local-first storage in IndexedDB, mirrored in memory so the UI never waits.
//   sessions: the GitHub copy of each session file (id → path, blob sha, data)
//   outbox:   changes not yet on GitHub (id → put | del)
//   kv:       settings and token, coach.json, the workout draft, sync state

import { openDB } from 'idb';
import type { DBSchema, IDBPDatabase } from 'idb';
import { sortSessions } from '../core/session';
import type { Session } from '../core/types';

export interface SessionRec {
  id: string;
  path: string;
  sha: string;
  data: Session;
  /** When this phone last wrote the file (ms), to ignore a stale tree right after a push. */
  pushedAt?: number;
}

export interface OutboxItem {
  id: string;
  op: 'put' | 'del';
  data?: Session;
  /** Known path of the file, so it never moves. */
  path?: string;
  /** Changes on every edit: a push only clears the item if it is still the same revision. */
  rev: number;
  /** First queued, for oldest-first pushes. */
  at: number;
  /** Last error for this item, if a push of it failed after the retry. */
  err?: string;
}

export interface Settings {
  owner: string;
  repo: string;
  token: string;
}

interface Schema extends DBSchema {
  sessions: { key: string; value: SessionRec };
  outbox: { key: string; value: OutboxItem };
  kv: { key: string; value: unknown };
}

export const DB_NAME = 'training-tracker';

export class Store {
  readonly sessions = new Map<string, SessionRec>();
  readonly outbox = new Map<string, OutboxItem>();
  private readonly kv = new Map<string, unknown>();
  private lastRev = 0;
  /** Bumped on every change, so the UI can tell when to repaint. */
  version = 0;

  private constructor(private readonly db: IDBPDatabase<Schema>) {}

  static async open(name: string = DB_NAME): Promise<Store> {
    const db = await openDB<Schema>(name, 1, {
      upgrade(d) {
        d.createObjectStore('sessions', { keyPath: 'id' });
        d.createObjectStore('outbox', { keyPath: 'id' });
        d.createObjectStore('kv');
      },
    });
    const st = new Store(db);
    const [sessions, outbox, keys, values] = await Promise.all([
      db.getAll('sessions'),
      db.getAll('outbox'),
      db.getAllKeys('kv'),
      db.getAll('kv'),
    ]);
    for (const r of sessions) st.sessions.set(r.id, r);
    for (const o of outbox) {
      st.outbox.set(o.id, o);
      st.lastRev = Math.max(st.lastRev, o.rev);
    }
    keys.forEach((k, i) => st.kv.set(String(k), values[i]));
    return st;
  }

  /** Every session as the user sees it: GitHub copies overlaid with the outbox, newest first. */
  merged(): Session[] {
    const m = new Map<string, Session>();
    for (const r of this.sessions.values()) m.set(r.id, r.data);
    for (const o of this.outbox.values()) {
      if (o.op === 'del') m.delete(o.id);
      else if (o.data) m.set(o.id, o.data);
    }
    return sortSessions([...m.values()]);
  }

  private nextRev(): number {
    this.lastRev = Math.max(this.lastRev + 1, Date.now());
    return this.lastRev;
  }

  private item(id: string, op: 'put' | 'del', data?: Session): OutboxItem {
    const prev = this.outbox.get(id);
    const item: OutboxItem = { id, op, rev: this.nextRev(), at: prev?.at ?? Date.now() };
    const path = this.sessions.get(id)?.path ?? prev?.path;
    if (path) item.path = path;
    if (data) item.data = data;
    return item;
  }

  async enqueuePut(s: Session): Promise<void> {
    const item = this.item(s.id, 'put', s);
    this.outbox.set(s.id, item);
    this.version++;
    await this.db.put('outbox', item);
  }

  async enqueueDel(id: string): Promise<void> {
    const item = this.item(id, 'del');
    this.outbox.set(id, item);
    this.version++;
    await this.db.put('outbox', item);
  }

  /** Clear an outbox item after a push, unless it was edited meanwhile. */
  async finishOutbox(id: string, rev: number): Promise<boolean> {
    const cur = this.outbox.get(id);
    if (!cur || cur.rev !== rev) return false;
    this.outbox.delete(id);
    this.version++;
    await this.db.delete('outbox', id);
    return true;
  }

  async markOutbox(id: string, rev: number, err: string): Promise<void> {
    const cur = this.outbox.get(id);
    if (!cur || cur.rev !== rev) return;
    cur.err = err;
    this.version++;
    await this.db.put('outbox', cur);
  }

  async putRec(rec: SessionRec): Promise<void> {
    this.sessions.set(rec.id, rec);
    this.version++;
    await this.db.put('sessions', rec);
  }

  async delRec(id: string): Promise<void> {
    this.sessions.delete(id);
    this.version++;
    await this.db.delete('sessions', id);
  }

  get<T>(key: string): T | undefined {
    return this.kv.get(key) as T | undefined;
  }

  async set(key: string, value: unknown): Promise<void> {
    this.kv.set(key, value);
    this.version++;
    await this.db.put('kv', value, key);
  }

  async del(key: string): Promise<void> {
    this.kv.delete(key);
    this.version++;
    await this.db.delete('kv', key);
  }

  close(): void {
    this.db.close();
  }
}
