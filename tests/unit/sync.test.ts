import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { setLang } from '../../src/core/i18n';
import { Store } from '../../src/data/store';
import { GitHub } from '../../src/data/github';
import { SyncEngine, ago, statusText, testConnection } from '../../src/data/sync';
import { normalizeCoach } from '../../src/core/coach';
import { serializeSession } from '../../src/core/session';
import { boxingSession } from '../../src/core/save';
import type { Session } from '../../src/core/types';
import { FakeGitHub } from '../support/fake-github';
import { coachText, repoFiles } from '../support/fixtures';

// These tests check the English wording; i18n.test.ts checks French, the default.
beforeAll(() => {
  setLang('en');
});

let n = 0;
let clock = Date.UTC(2026, 11, 16, 12);

async function setup(files = repoFiles(), opts: { token?: boolean } = {}) {
  const gh = new FakeGitHub(files);
  const store = await Store.open('tt-test-' + ++n);
  if (opts.token !== false) await store.set('settings', { owner: 'tester', repo: 'training-data', token: gh.token });
  const sync = new SyncEngine({ store, fetchFn: gh.fetch, now: () => clock });
  const client = () => new GitHub({ owner: 'tester', repo: 'training-data', token: gh.token }, gh.fetch);
  return { gh, store, sync, client };
}

/** First sync done, call log cleared, and the clock moved past the "just pushed" window. */
async function synced(files = repoFiles()) {
  const t = await setup(files);
  await t.sync.run();
  t.gh.reset();
  clock += 10 * 60_000;
  return t;
}

const GYM_A = 'sessions/2026/2026-12-07_sfixgyma0001.json';
const BOX = 'sessions/2026/2026-12-12_sfixbox00001.json';
const RUN = 'sessions/2026/2026-12-10_sfixrun00001.json';
const box = (id: string, date = '2026-12-16'): Session => boxingSession(id, date, new Date(clock));

beforeEach(() => {
  clock = Date.UTC(2026, 11, 16, 12);
});

describe('pull', () => {
  it('first sync reads the tree, every session file and coach.json', async () => {
    const { gh, store, sync } = await setup();
    await sync.run();
    expect(sync.problem).toBeNull();
    expect(gh.log().filter((c) => c.startsWith('GET /git/trees'))).toHaveLength(1);
    expect(gh.log().filter((c) => c.startsWith('GET /git/blobs'))).toHaveLength(7);
    expect(store.merged().map((s) => s.id)).toEqual([
      'sfixrun00002',
      'sfixbox00001',
      'sfixcal00001',
      'sfixrun00001',
      'sfixgymb0001',
      'sfixgyma0001',
    ]);
    expect(normalizeCoach(store.get('coach')).targets.box).toBe(3);
    expect(sync.lastOk).toBe(clock);
  });

  it('later syncs fetch only blobs whose sha changed', async () => {
    const { gh, store, sync } = await synced();
    await sync.run();
    expect(gh.log()).toEqual(['GET /git/trees/HEAD?recursive=1']);
    gh.write(RUN, gh.text(RUN)!.replace('Easy loop by the river.', 'Edited on GitHub'));
    gh.reset();
    await sync.run();
    expect(gh.log()).toEqual(['GET /git/trees/HEAD?recursive=1', `GET /git/blobs/${gh.sha(RUN)}`]);
    expect(store.merged().find((s) => s.id === 'sfixrun00001')?.notes).toBe('Edited on GitHub');
  });

  it('takes coach.json edits on the next sync', async () => {
    const { gh, store, sync } = await synced();
    const raw = JSON.parse(coachText());
    raw.msg = 'New plan from Claude';
    raw.next['Gym A|Bench press'].kg = 55;
    gh.write('coach.json', JSON.stringify(raw, null, 2));
    await sync.run();
    const c = normalizeCoach(store.get('coach'));
    expect(c.msg).toBe('New plan from Claude');
    expect(c.next['Gym A|Bench press']?.kg).toBe(55);
  });

  it('keeps the last good coach.json when the new one does not parse', async () => {
    const { gh, store, sync } = await synced();
    gh.write('coach.json', '{ "msg": "oops", }');
    await sync.run();
    expect(normalizeCoach(store.get('coach')).msg).toMatch(/^Test week/);
    expect(sync.coachWarning).toMatch(/^coach\.json has an error .*keeps using the last good copy\.$/);
    expect(sync.problem).toBeNull();
    gh.reset();
    await sync.run();
    expect(gh.log()).toEqual(['GET /git/trees/HEAD?recursive=1']);
    expect(sync.coachWarning).not.toBeNull();
    gh.write('coach.json', JSON.stringify({ msg: 'Fixed' }));
    await sync.run();
    expect(normalizeCoach(store.get('coach')).msg).toBe('Fixed');
    expect(sync.coachWarning).toBeNull();
  });

  it('skips session files that are not valid, without fetching them again', async () => {
    const { gh, store, sync } = await synced();
    gh.write('sessions/2026/2026-12-15_sbad.json', 'not json');
    await sync.run();
    expect(store.sessions.has('sbad')).toBe(false);
    gh.reset();
    await sync.run();
    expect(gh.log()).toEqual(['GET /git/trees/HEAD?recursive=1']);
  });

  it('lets GitHub win over the local copy unless the session is still in the outbox', async () => {
    const { gh, store, sync, client } = await synced();
    gh.write(RUN, gh.text(RUN)!.replace('Easy loop by the river.', 'remote'));
    gh.write(BOX, gh.text(BOX)!.replace('Jab and footwork.', 'remote'));
    const local = { ...store.merged().find((s) => s.id === 'sfixbox00001')!, notes: 'local' };
    await store.enqueuePut(local);
    await sync.pull(client());
    expect(store.merged().find((s) => s.id === 'sfixrun00001')?.notes).toBe('remote');
    expect(store.merged().find((s) => s.id === 'sfixbox00001')?.notes).toBe('local');
    gh.reset();
    await sync.run();
    expect(gh.calls.find((c) => c.method === 'PUT')).toMatchObject({ path: '/contents/' + BOX, status: 200 });
    expect(JSON.parse(gh.text(BOX)!).notes).toBe('local');
  });

  it('removes sessions deleted on GitHub, unless they wait in the outbox', async () => {
    const { gh, store, sync, client } = await synced();
    gh.remove(RUN);
    gh.remove(BOX);
    await store.enqueuePut({ ...store.merged().find((s) => s.id === 'sfixbox00001')!, notes: 'keep me' });
    await sync.pull(client());
    const ids = store.merged().map((s) => s.id);
    expect(ids).not.toContain('sfixrun00001');
    expect(ids).toContain('sfixbox00001');
    await sync.run();
    expect(JSON.parse(gh.text(BOX)!).notes).toBe('keep me');
  });
});

describe('push', () => {
  it('writes a new session to sessions/YYYY/YYYY-MM-DD_<id>.json and clears the outbox', async () => {
    const { gh, store, sync } = await synced();
    const s = box('snew0001');
    await store.enqueuePut(s);
    expect(store.merged()[0]?.id).toBe('snew0001');
    await sync.run();
    const path = 'sessions/2026/2026-12-16_snew0001.json';
    expect(gh.calls[0]).toEqual({ method: 'PUT', path: '/contents/' + path, status: 201, message: 'Log Boxing 2026-12-16' });
    expect(gh.text(path)).toBe(serializeSession(s));
    expect(store.outbox.size).toBe(0);
    expect(store.sessions.get('snew0001')?.sha).toBe(gh.sha(path));
    expect(gh.log().filter((c) => c.startsWith('GET /git/blobs'))).toEqual([]);
  });

  it('updates an existing file with its sha and never moves it, even when the date changes', async () => {
    const { gh, store, sync } = await synced();
    const before = gh.sha(GYM_A);
    const s = { ...store.merged().find((x) => x.id === 'sfixgyma0001')!, date: '2026-12-08', notes: 'Moved' };
    await store.enqueuePut(s);
    await sync.run();
    expect(gh.calls[0]).toMatchObject({ method: 'PUT', path: '/contents/' + GYM_A, sha: before, status: 200 });
    expect(gh.calls[0]?.message).toBe('Update Gym A 2026-12-08');
    expect(JSON.parse(gh.text(GYM_A)!).date).toBe('2026-12-08');
    expect(gh.sessionPaths().filter((p) => p.includes('sfixgyma0001'))).toEqual([GYM_A]);
  });

  it('deletes with the file sha', async () => {
    const { gh, store, sync } = await synced();
    const sha = gh.sha(BOX);
    await store.enqueueDel('sfixbox00001');
    expect(store.merged().some((s) => s.id === 'sfixbox00001')).toBe(false);
    await sync.run();
    expect(gh.calls[0]).toEqual({ method: 'DELETE', path: '/contents/' + BOX, status: 200, sha, message: 'Delete Boxing 2026-12-12' });
    expect(gh.text(BOX)).toBeUndefined();
    expect(store.sessions.has('sfixbox00001')).toBe(false);
    expect(store.outbox.size).toBe(0);
  });

  it('treats a file already gone from GitHub as deleted', async () => {
    const { gh, store, sync } = await synced();
    gh.remove(BOX);
    await store.enqueueDel('sfixbox00001');
    await sync.run();
    expect(gh.calls[0]).toMatchObject({ method: 'DELETE', status: 404 });
    expect(store.outbox.size).toBe(0);
    expect(sync.problem).toBeNull();
  });

  it('refetches the sha and retries once on a 409 conflict', async () => {
    const { gh, store, sync } = await synced();
    gh.write(BOX, gh.text(BOX)!.replace('Jab and footwork.', 'Edited by Claude'));
    await store.enqueuePut({ ...store.merged().find((s) => s.id === 'sfixbox00001')!, notes: 'Phone edit' });
    await sync.run();
    expect(gh.log().slice(0, 3)).toEqual([`PUT /contents/${BOX}`, `GET /contents/${BOX}`, `PUT /contents/${BOX}`]);
    expect(gh.calls.map((c) => c.status).slice(0, 3)).toEqual([409, 200, 200]);
    expect(JSON.parse(gh.text(BOX)!).notes).toBe('Phone edit');
    expect(store.outbox.size).toBe(0);
  });

  it('retries once on a 422 when the file already exists', async () => {
    const { gh, store, sync } = await synced();
    const s = box('sdup0001');
    gh.write('sessions/2026/2026-12-16_sdup0001.json', '{}\n');
    await store.enqueuePut(s);
    await sync.run();
    expect(gh.calls.map((c) => `${c.method} ${c.status}`).slice(0, 3)).toEqual(['PUT 422', 'GET 200', 'PUT 200']);
    expect(gh.text('sessions/2026/2026-12-16_sdup0001.json')).toBe(serializeSession(s));
  });

  it('keeps a change GitHub still refuses after the retry, and pushes the others', async () => {
    const { gh, store, sync } = await synced();
    gh.rules.push({ method: 'PUT', path: /sstuck/, status: 409, times: 2 });
    await store.enqueuePut(box('sstuck01'));
    await store.enqueuePut(box('sfine001'));
    await sync.run();
    expect(store.outbox.has('sstuck01')).toBe(true);
    expect(store.outbox.get('sstuck01')?.err).toBeTruthy();
    expect(store.outbox.has('sfine001')).toBe(false);
    expect(sync.failed).toBe(1);
    expect(sync.status()).toBe('1 change waiting');
    await sync.run();
    expect(store.outbox.size).toBe(0);
  });

  it('pushes again when a session changes while its push is in flight', async () => {
    const { gh, store, sync } = await synced();
    const s = box('sedit001');
    let once = true;
    gh.beforeWrite = async () => {
      if (once) {
        once = false;
        await store.enqueuePut({ ...s, notes: 'second version' });
      }
    };
    await store.enqueuePut(s);
    await sync.run();
    expect(gh.calls.filter((c) => c.method === 'PUT').map((c) => c.message)).toEqual([
      'Log Boxing 2026-12-16',
      'Update Boxing 2026-12-16',
    ]);
    expect(JSON.parse(gh.text('sessions/2026/2026-12-16_sedit001.json')!).notes).toBe('second version');
    expect(store.outbox.size).toBe(0);
  });

  it('deletes the new file when Undo is tapped while it is being pushed', async () => {
    const { gh, store, sync } = await synced();
    gh.beforeWrite = async (_p, method) => {
      if (method === 'PUT') await store.enqueueDel('sundo001');
    };
    await store.enqueuePut(box('sundo001'));
    await sync.run();
    expect(gh.commits.map((c) => c.op)).toEqual(['put', 'delete']);
    expect(gh.sessionPaths().some((p) => p.includes('sundo001'))).toBe(false);
    expect(store.merged().some((s) => s.id === 'sundo001')).toBe(false);
    expect(store.outbox.size).toBe(0);
  });

  it('never calls GitHub to delete a session that never reached it', async () => {
    const { gh, store, sync } = await synced();
    await store.enqueuePut(box('slocal01'));
    await store.enqueueDel('slocal01');
    await sync.run();
    expect(gh.calls.filter((c) => c.method !== 'GET')).toEqual([]);
    expect(store.outbox.size).toBe(0);
  });

  it('writes accents and emoji as UTF-8', async () => {
    const { gh, store, sync } = await synced();
    const s = { ...box('sutf8001'), notes: 'Séance très dure — 💪' };
    await store.enqueuePut(s);
    await sync.run();
    expect(JSON.parse(gh.text('sessions/2026/2026-12-16_sutf8001.json')!).notes).toBe('Séance très dure — 💪');
  });
});

describe('failures and status', () => {
  it('keeps everything on the phone while offline, then syncs', async () => {
    const { gh, store, sync } = await synced();
    gh.offline = true;
    await store.enqueuePut(box('soff0001'));
    await sync.run();
    expect(sync.problem?.kind).toBe('offline');
    expect(sync.status()).toBe('Offline · 1 waiting');
    expect(store.outbox.size).toBe(1);
    gh.offline = false;
    await sync.run();
    expect(sync.problem).toBeNull();
    expect(store.outbox.size).toBe(0);
    expect(gh.sessionPaths()).toContain('sessions/2026/2026-12-16_soff0001.json');
  });

  it('survives an app restart with changes still waiting', async () => {
    const { gh, store, sync } = await synced();
    gh.offline = true;
    await store.enqueuePut(box('srestart'));
    await sync.run();
    store.close();
    const again = await Store.open('tt-test-' + n);
    expect(again.outbox.get('srestart')?.data?.id).toBe('srestart');
    expect(again.merged()[0]?.id).toBe('srestart');
    gh.offline = false;
    await new SyncEngine({ store: again, fetchFn: gh.fetch }).run();
    expect(again.outbox.size).toBe(0);
  });

  it('reports a rejected token, missing write access, a missing repo and the rate limit', async () => {
    const t = await synced();
    await t.store.enqueuePut(box('sfail001'));
    t.gh.token = 'rotated';
    await t.sync.run();
    expect([t.sync.problem?.kind, t.sync.status()]).toEqual(['auth', 'Token rejected']);
    t.gh.token = 'test-token-not-real';
    t.gh.rules.push({ method: 'PUT', status: 403, body: { message: 'Resource not accessible by personal access token' } });
    await t.sync.run();
    expect([t.sync.problem?.kind, t.sync.status()]).toEqual(['forbidden', 'No write access']);
    expect(t.sync.problem?.message).toBe("The token can't write to tester/training-data. Give it Contents: Read and write, then sync again.");
    t.gh.rules.push({ status: 403, headers: { 'x-ratelimit-remaining': '0' }, body: { message: 'API rate limit exceeded' } });
    await t.sync.run();
    expect(t.sync.problem?.kind).toBe('ratelimit');
    t.gh.repo = 'renamed';
    await t.sync.run();
    expect([t.sync.problem?.kind, t.sync.status()]).toEqual(['notfound', 'Repo not found']);
    expect(t.store.outbox.size).toBe(1);
    t.gh.repo = 'training-data';
    await t.sync.run();
    expect(t.sync.problem).toBeNull();
    expect(t.store.outbox.size).toBe(0);
  });

  it('needs a token first, and makes no request without one', async () => {
    const { gh, sync } = await setup(repoFiles(), { token: false });
    await sync.run();
    expect(sync.problem?.kind).toBe('notoken');
    expect(sync.status()).toBe('Not connected');
    expect(gh.calls).toEqual([]);
  });

  it('shows a quiet status line', () => {
    const base = { busy: false, pending: 0, problem: null, lastOk: 1_000_000 };
    expect(statusText({ ...base, busy: true }, 0)).toBe('Syncing…');
    expect(statusText(base, 1_000_000 + 20_000)).toBe('Synced just now');
    expect(statusText(base, 1_000_000 + 2 * 60_000)).toBe('Synced 2 min ago');
    expect(statusText({ ...base, pending: 3 }, 0)).toBe('3 changes waiting');
    expect(statusText({ ...base, problem: { kind: 'offline', message: '' } }, 0)).toBe('Offline');
    expect(statusText({ ...base, lastOk: null }, 0)).toBe('Not synced yet');
    expect(ago(5 * 3_600_000)).toBe('5 h ago');
    expect(ago(3 * 86_400_000)).toBe('3 days ago');
  });

  it('tests the connection and warns about a public repo', async () => {
    const { gh } = await setup();
    const s = { owner: 'tester', repo: 'training-data', token: gh.token };
    expect(await testConnection(s, gh.fetch)).toEqual({
      ok: true,
      text: 'Connected to tester/training-data · 6 session files · coach.json found',
      warn: undefined,
    });
    gh.isPrivate = false;
    expect((await testConnection(s, gh.fetch)).warn).toMatch(/public/);
    expect(await testConnection({ ...s, token: 'nope' }, gh.fetch)).toMatchObject({ ok: false });
  });
});
