import { beforeAll, describe, expect, it } from 'vitest';
import { setLang } from '../../src/core/i18n';
import { IMPORT_PATH, importRuns } from '../../src/data/importer';
import { Store } from '../../src/data/store';
import { SyncEngine, testConnection } from '../../src/data/sync';
import { FakeGitHub } from '../support/fake-github';
import { IMPORTED_ID, importedPath, importedRun, importerFile, repoFiles } from '../support/fixtures';

// These tests check the English wording; i18n.test.ts checks French, the default.
beforeAll(() => {
  setLang('en');
});

let n = 0;

async function setup(files = [...repoFiles(), importerFile()]) {
  const gh = new FakeGitHub(files);
  const store = await Store.open('tt-import-' + ++n);
  await store.set('settings', { owner: 'tester', repo: 'training-data', token: gh.token });
  const sync = new SyncEngine({ store, fetchFn: gh.fetch });
  await sync.run();
  gh.reset();
  const steps: string[] = [];
  const go = () => importRuns({ sync, store, fetchFn: gh.fetch, sleep: async () => undefined, onStep: (t) => steps.push(t) });
  return { gh, store, sync, go, steps };
}

describe('Import from Garmin', () => {
  it('is offered only when the repo has the import workflow', async () => {
    const t = await setup();
    expect(IMPORT_PATH).toBe(importerFile().path);
    expect(t.store.get('importer')).toBe(true);
    t.gh.remove(IMPORT_PATH);
    await t.sync.run();
    expect(t.store.get('importer')).toBe(false);
    const plain = await setup(repoFiles());
    expect(plain.store.get('importer')).toBe(false);
    const s = { owner: 'tester', repo: 'training-data', token: t.gh.token };
    expect((await testConnection(s, (await setup()).gh.fetch)).text).toContain('· run import set up');
  });

  it('starts the workflow on the default branch, waits for it, then syncs the new runs in', async () => {
    const t = await setup();
    t.gh.onRunComplete = () => t.gh.write(importedPath('2026-12-16'), importedRun('2026-12-16'));
    const r = await t.go();
    expect(r.ok && r.added.map((s) => s.id)).toEqual([IMPORTED_ID]);
    expect(t.gh.calls.find((c) => c.method === 'POST')).toMatchObject({
      path: '/actions/workflows/import-runs.yml/dispatches',
      status: 204,
      ref: 'main',
    });
    expect(t.gh.log().slice(0, 3)).toEqual([
      'GET /actions/workflows/import-runs.yml/runs?event=workflow_dispatch&per_page=1',
      'GET ',
      'POST /actions/workflows/import-runs.yml/dispatches',
    ]);
    expect(t.steps).toEqual(['Importing from Garmin… about a minute.', 'Syncing…']);
    expect(t.store.merged().find((s) => s.id === IMPORTED_ID)?.watch).toMatchObject({ name: 'Intervals 6x800' });
  });

  it('waits for its own run, not an earlier one', async () => {
    const t = await setup();
    await t.go();
    t.gh.runSteps = 3;
    t.gh.onRunComplete = (run) => {
      if (run.id === 9002) t.gh.write(importedPath('2026-12-16'), importedRun('2026-12-16'));
    };
    const r = await t.go();
    expect(r.ok && r.added).toHaveLength(1);
  });

  it('says when nothing new came in', async () => {
    const t = await setup();
    const r = await t.go();
    expect(r).toEqual({ ok: true, added: [] });
  });

  it('explains a token without Actions permission, a failed run and a run that takes too long', async () => {
    const t = await setup();
    t.gh.rules.push({ path: /^\/actions\//, status: 403, body: { message: 'Resource not accessible by personal access token' } });
    let r = await t.go();
    expect(r).toEqual({
      ok: false,
      message: "The token can't start the import. On GitHub, give it Actions: Read and write for training-data, then try again.",
    });
    t.gh.runConclusion = 'failure';
    r = await t.go();
    expect(r).toEqual({ ok: false, message: 'The import failed on GitHub. Its log says why.', url: 'https://github.com/tester/training-data/actions/runs/9001' });
    t.gh.runConclusion = 'success';
    t.gh.runSteps = 1000;
    r = await t.go();
    expect(r).toMatchObject({ ok: false, message: 'The import is still running on GitHub. Your runs show up at the next sync.' });
  });

  it('needs the token and the workflow', async () => {
    const t = await setup(repoFiles());
    expect(await t.go()).toEqual({
      ok: false,
      message: "There is no Import runs workflow in tester/training-data, or the token can't see it.",
    });
    await t.store.set('settings', { owner: 'tester', repo: 'training-data', token: '' });
    expect(await t.go()).toEqual({ ok: false, message: 'Add your GitHub token in Settings first.' });
  });
});
