// The brief's end-to-end run at 390×844: connect, then log a gym session, boxing and a run
// against a fake GitHub, and check the exact files and commits it writes.

import { expect, test } from '@playwright/test';
import { IMPORTED_ID, importedPath, importedRun } from '../support/fixtures';
import { NOW, TODAY, connect, idOf, oneNewFile, setup } from './helpers';

const SAVED = NOW.toISOString();

test('logs gym, boxing and a run, and writes the exact files', async ({ page }) => {
  const { gh, consoleLines } = await setup(page);

  // Before the token: everything works locally, a card says how to connect.
  await expect(page.locator('.card.coach b').first()).toHaveText('Connect your training data');
  await expect(page.locator('.pill').first()).toHaveText('Not connected');
  await connect(page, gh);
  await expect(page.locator('.band h1')).toHaveText('Gym B + Boxing + Easy');
  await expect(page.locator('.pill').first()).toHaveText('Synced just now');
  gh.reset();

  // Gym B: type a weight, tick sets, finish.
  let before = gh.sessionPaths();
  await page.locator('button[data-a="start"][data-t="Gym B"]').click();
  await expect(page.locator('.ed-h b')).toHaveText('Gym B');
  await expect(page.locator('#ex0 .tip')).toHaveText('Claude: First squat day: pick a weight you could lift 10 times.');
  await expect(page.locator('#kg-1-0')).toHaveAttribute('placeholder', '30');
  await page.locator('#kg-0-0').fill('60');
  await expect(page.locator('#kg-0-2')).toHaveAttribute('placeholder', '60');
  await page.locator('button[data-a="all"][data-i="0"]').click();
  await page.locator('button[data-a="tick"][data-i="1"][data-j="0"]').click();
  await page.locator('button[data-a="all"][data-i="2"]').click();
  await expect(page.locator('#setc')).toHaveText('6 of 7 sets done');
  await page.locator('button[data-a="finish"]').click();
  await expect(page.locator('#sheet-b h2')).toHaveText('Finish Gym B');
  await page.locator('#sheet-b button[data-a="rpe"][data-v="7"]').click();
  await page.locator('#f-notes').fill('Felt strong.');
  await page.locator('button[data-a="save"]').click();
  await expect(page.locator('#toast')).toContainText('Gym B saved · 6 sets');
  const gymPath = await oneNewFile(gh, before);
  const gymId = idOf(gymPath);
  expect(gymPath).toBe(`sessions/2026/${TODAY}_${gymId}.json`);
  expect(gh.text(gymPath)).toBe(`{
  "v": 1,
  "id": "${gymId}",
  "kind": "gym",
  "tpl": "Gym B",
  "date": "${TODAY}",
  "min": 60,
  "rpe": 7,
  "notes": "Felt strong.",
  "ex": [
    { "name": "Back squat", "unit": "reps", "sets": [{ "kg": 60, "reps": 6 }, { "kg": 60, "reps": 6 }, { "kg": 60, "reps": 6 }] },
    { "name": "Leg curl", "unit": "reps", "sets": [{ "kg": 30, "reps": 12 }] },
    { "name": "Farmer's carry", "unit": "m", "sets": [{ "kg": 24, "m": 30 }, { "kg": 24, "m": 30 }] }
  ],
  "savedAt": "${SAVED}"
}
`);

  // Boxing: one tap on the plan card.
  before = gh.sessionPaths();
  await page.locator('button[data-a="box20"]').click();
  await expect(page.locator('#toast')).toContainText('Boxing 20 min logged');
  const boxPath = await oneNewFile(gh, before);
  const boxId = idOf(boxPath);
  expect(gh.text(boxPath)).toBe(`{
  "v": 1,
  "id": "${boxId}",
  "kind": "box",
  "tpl": "Boxing",
  "date": "${TODAY}",
  "min": 20,
  "rpe": null,
  "notes": "",
  "savedAt": "${SAVED}"
}
`);

  // Easy run: distance comes from the last Easy run, pace and feedback work out as you type.
  before = gh.sessionPaths();
  await page.locator('button[data-a="run"][data-r="Easy"]').click();
  await expect(page.locator('.chip.on')).toHaveText('Easy');
  await expect(page.locator('#r-km')).toHaveValue('6.5');
  await page.locator('#r-mm').fill('38');
  await page.locator('#r-ss').fill('05');
  await expect(page.locator('#pace')).toContainText('5:52');
  await expect(page.locator('#pace small')).toHaveText('Right in the easy zone');
  await page.locator('#r-hr').fill('141');
  await page.locator('button[data-a="rpe"][data-v="5"]').click();
  await page.locator('button[data-a="saverun"]').click();
  await expect(page.locator('#toast')).toContainText('Run saved · 5:52 /km');
  const runPath = await oneNewFile(gh, before);
  const runId = idOf(runPath);
  expect(gh.text(runPath)).toBe(`{
  "v": 1,
  "id": "${runId}",
  "kind": "run",
  "tpl": "Run",
  "date": "${TODAY}",
  "min": 45,
  "rpe": 5,
  "notes": "",
  "run": { "type": "Easy", "km": 6.5, "sec": 2285, "hr": 141 },
  "savedAt": "${SAVED}"
}
`);

  expect(gh.commits).toEqual([
    { op: 'put', path: gymPath, message: `Log Gym B ${TODAY}` },
    { op: 'put', path: boxPath, message: `Log Boxing ${TODAY}` },
    { op: 'put', path: runPath, message: `Log Easy run ${TODAY}` },
  ]);
  // New files are created without a sha, never overwritten blind.
  expect(gh.calls.filter((c) => c.method === 'PUT').every((c) => c.status === 201 && !c.sha)).toBe(true);

  // Today shows the three as done and the week counters moved.
  await expect(page.locator('.plan b')).toHaveText(['Gym B · done', 'Boxing · done', 'Easy · done']);
  await expect(page.locator('.wk div')).toContainText(['1/2', '1/2', '0/1', '1/3']);

  // Edit the gym session's date: same file, new content, "Update" commit.
  await page.locator('#nav button[data-v="log"]').click();
  await page.locator(`button[data-a="open"][data-id="${gymId}"]`).click();
  await expect(page.locator('.ed-h small')).toHaveText('Editing Wed 16 Dec');
  await page.locator('button[data-a="finish"]').click();
  await page.locator('#f-date').fill('2026-12-15');
  await page.locator('button[data-a="save"]').click();
  await expect(page.locator('#toast')).toContainText('Changes saved');
  await expect.poll(() => gh.commits.length).toBe(4);
  expect(gh.commits[3]).toEqual({ op: 'put', path: gymPath, message: 'Update Gym B 2026-12-15' });
  expect(gh.text(gymPath)).toContain('"date": "2026-12-15",');
  expect(gh.sessionPaths().filter((p) => p.includes(gymId))).toEqual([gymPath]);

  // Delete the boxing session from History (two taps).
  await page.locator('#nav button[data-v="log"]').click();
  await page.locator(`button[data-a="open"][data-id="${boxId}"]`).click();
  await page.locator('button[data-a="qdel"]').click();
  await expect(page.locator('button[data-a="qdel"]')).toHaveText('Tap again to confirm');
  await page.locator('button[data-a="qdel"]').click();
  await expect.poll(() => gh.text(boxPath)).toBeUndefined();
  expect(gh.commits[4]).toEqual({ op: 'delete', path: boxPath, message: `Delete Boxing ${TODAY}` });

  // The token never reached the console.
  expect(consoleLines.filter((l) => l.includes(gh.token))).toEqual([]);
  expect(consoleLines.filter((l) => l.startsWith('pageerror'))).toEqual([]);
});

test('logs offline and syncs when the connection is back', async ({ page, context }) => {
  const { gh } = await setup(page, { connect: true });
  const pill = page.locator('.pill').first();

  // Phone offline: the session is kept and synced by itself when the connection comes back.
  let before = gh.sessionPaths();
  await context.setOffline(true);
  await expect(pill).toHaveText('Offline');
  await page.locator('button[data-a="pick"][data-t="Other sport"]').click();
  await page.locator('button[data-a="qsport"][data-v="MTB"]').click();
  await page.locator('button[data-a="qmin"][data-v="90"]').click();
  await page.locator('button[data-a="qsave"]').click();
  await expect(page.locator('#toast')).toContainText('MTB 90 min logged');
  await expect(pill).toHaveText('Offline · 1 waiting');
  expect(gh.sessionPaths()).toEqual(before);
  await context.setOffline(false);
  const path = await oneNewFile(gh, before);
  expect(gh.text(path)).toContain('"tpl": "MTB",');
  expect(gh.text(path)).toContain('"min": 90,');
  await expect(pill).toHaveText('Synced just now');

  // GitHub out of reach and the app closed: the change waits on the phone.
  before = gh.sessionPaths();
  gh.offline = true;
  await page.locator('button[data-a="box20"]').click();
  await expect(pill).toHaveText('Offline · 1 waiting');
  await page.reload();
  await expect(pill).toHaveText('Offline · 1 waiting');
  await expect(page.locator('.plan b').filter({ hasText: 'Boxing · done' })).toHaveCount(1);
  gh.offline = false;
  await pill.click();
  const boxPath = await oneNewFile(gh, before);
  expect(gh.text(boxPath)).toContain('"kind": "box",');
  await expect(pill).toHaveText('Synced just now');
});

test('a coach.json edit on GitHub changes the plan, hints and notes after the next sync', async ({ page }) => {
  const { gh } = await setup(page, { connect: true });
  const coach = JSON.parse(gh.text('coach.json') ?? '{}');
  coach.msg = 'New week: bench focus.';
  coach.plan['2026-12-14'][2] = [{ t: 'Gym A' }];
  coach.next['Gym A|Bench press'] = { sets: 5, kg: 55, reps: 3, note: 'Heavy triples today.' };
  gh.write('coach.json', JSON.stringify(coach, null, 2) + '\n');

  await page.locator('.pill').first().click();
  await expect(page.locator('.band h1')).toHaveText('Gym A');
  await expect(page.locator('.card.coach p')).toHaveText('New week: bench focus.');
  await page.locator('button[data-a="start"][data-t="Gym A"]').click();
  await expect(page.locator('#ex0 .set')).toHaveCount(5);
  await expect(page.locator('#kg-0-0')).toHaveAttribute('placeholder', '55');
  await expect(page.locator('#v-0-0')).toHaveAttribute('placeholder', '3');
  await expect(page.locator('#ex0 .tip')).toHaveText('Claude: Heavy triples today.');
});

test('Android back closes sheets and leaves the workout screen instead of quitting', async ({ page }) => {
  await setup(page, { connect: true });
  const back = () => page.evaluate(() => history.back());

  await page.locator('button[data-a="pick"][data-t="Boxing"]').click();
  await expect(page.locator('#sheet')).toBeVisible();
  await back();
  await expect(page.locator('#sheet')).toBeHidden();
  await expect(page.locator('.band h1')).toHaveText('Gym B + Boxing + Easy');

  await page.locator('button[data-a="pick"][data-t="Gym A"]').click();
  await page.locator('button[data-a="tick"][data-i="0"][data-j="0"]').click();
  await page.locator('button[data-a="finish"]').click();
  await expect(page.locator('#sheet')).toBeVisible();
  await back();
  await expect(page.locator('#sheet')).toBeHidden();
  await expect(page.locator('.ed-h b')).toHaveText('Gym A');
  await back();
  await expect(page.locator('.resume b')).toHaveText('Gym A in progress');
  await expect(page.locator('.resume small').first()).toContainText('1 of 11 sets done');

  // The draft survives closing the app.
  await page.reload();
  await expect(page.locator('.resume b')).toHaveText('Gym A in progress');

  await page.locator('#nav button[data-v="stats"]').click();
  await expect(page.locator('.band h1')).toHaveText('Progress');
  await back();
  await expect(page.locator('.resume b')).toHaveText('Gym A in progress');
});

test('Import from Garmin brings the run in, then Add effort rates it', async ({ page }) => {
  const { gh, consoleLines } = await setup(page, { connect: true, importer: true });
  const path = importedPath(TODAY);
  // The fake workflow run completes at the app's first look (2 s after the start).
  gh.runSteps = 1;

  // The run screen offers the import; the workflow "commits" the run when it completes.
  await page.locator('button[data-a="run"][data-r="Easy"]').click();
  await expect(page.locator('#imp b')).toHaveText('Ran with your watch?');
  gh.reset();
  gh.onRunComplete = () => gh.write(path, importedRun(TODAY));
  await page.locator('button[data-a="import"]').click();
  await expect(page.locator('button[data-a="import"]')).toBeDisabled();
  await expect(page.locator('#imp .smsg')).toHaveText('Importing from Garmin… about a minute.');
  await expect(page.locator('#toast')).toContainText('Intervals run imported', { timeout: 10_000 });
  expect(gh.calls.find((c) => c.method === 'POST')).toMatchObject({
    path: '/actions/workflows/import-runs.yml/dispatches',
    ref: 'main',
  });

  // The empty run form is gone; Today has the run, and its card asks for the effort.
  await expect(page.locator('.band h1')).toHaveText('Gym B + Boxing + Easy');
  await expect(page.locator('.resume')).toHaveCount(0);
  const card = page.locator('.card.plan', { hasText: 'Intervals · done' });
  await expect(card.locator('small')).toHaveText('6 × 800 m, avg 3:03 · 3:49 /km · HR 168');
  await card.locator(`button[data-a="open"][data-id="${IMPORTED_ID}"]`).click();
  await expect(page.locator('.ed-h small')).toHaveText('Editing Wed 16 Dec');
  await expect(page.locator('#imp')).toHaveCount(0);
  await expect(page.locator('.planl').first()).toHaveText('From your watch: “Intervals 6x800”, 9.84 km in 46:35.');
  await page.locator('button[data-a="rpe"][data-v="8"]').click();
  await page.locator('button[data-a="saverun"]').click();
  await expect(page.locator('#toast')).toContainText('Changes saved');

  // Same file, only the effort and savedAt changed: the watch record stays.
  await expect.poll(() => gh.text(path)).toBe(importedRun(TODAY, 8, SAVED));
  expect(gh.commits.at(-1)).toEqual({ op: 'put', path, message: `Update Intervals run ${TODAY}` });
  await expect(card.locator('button[data-a="open"]')).toHaveText('Edit');
  expect(consoleLines.filter((l) => l.includes(gh.token))).toEqual([]);
});

test('Import from Garmin says what to fix, and shows only when the repo has the import', async ({ page }) => {
  const { gh } = await setup(page, { connect: true, importer: true });
  gh.runSteps = 1;

  // Settings: its own section, here with a token that can't start workflows.
  await page.locator('#nav button[data-v="set"]').click();
  await expect(page.locator('h2.sec').filter({ hasText: 'Runs from your watch' })).toHaveCount(1);
  gh.rules.push({ path: /^\/actions\//, status: 403, body: { message: 'Resource not accessible by personal access token' } });
  await page.locator('button[data-a="import"]').click();
  await expect(page.locator('#imp .smsg.bad')).toHaveText(
    "The token can't start the import. On GitHub, give it Actions: Read and write for training-data, then try again.",
  );

  // A run that fails links to its log; nothing new keeps the form.
  gh.runConclusion = 'failure';
  await page.locator('button[data-a="import"]').click();
  await expect(page.locator('#imp .smsg.bad')).toHaveText('The import failed on GitHub. Its log says why.', { timeout: 10_000 });
  await expect(page.locator('#imp a')).toHaveAttribute('href', 'https://github.com/tester/training-data/actions/runs/9001');
  gh.runConclusion = 'success';
  await page.locator('#nav button[data-v="today"]').click();
  await page.locator('button[data-a="run"][data-r="Easy"]').click();
  await expect(page.locator('#imp .smsg')).toHaveCount(0);
  await page.locator('#r-mm').fill('40');
  await page.locator('button[data-a="import"]').click();
  await expect(page.locator('#imp .smsg')).toHaveText('No new run on Garmin yet. Has the watch synced? Try again in a minute.', {
    timeout: 10_000,
  });
  await expect(page.locator('#r-mm')).toHaveValue('40');

  // Without the workflow in the repo, neither the card nor the section shows.
  gh.remove('.github/workflows/import-runs.yml');
  await page.locator('button[data-a="leave"]').click();
  await page.locator('.pill').first().click();
  await expect(page.locator('.pill').first()).toHaveText('Synced just now');
  await page.locator('button[data-a="resume"]').click();
  await expect(page.locator('.ed-h b')).toHaveText('Run');
  await expect(page.locator('#imp')).toHaveCount(0);
  await page.locator('button[data-a="leave"]').click();
  await page.locator('#nav button[data-v="set"]').click();
  await expect(page.locator('h2.sec').filter({ hasText: 'Runs from your watch' })).toHaveCount(0);
});
