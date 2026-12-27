// The brief's end-to-end run at 390×844: connect, then log a gym session, boxing and a run
// against a fake GitHub, and check the exact files and commits it writes.

import { expect, test } from '@playwright/test';
import { IMPORTED_ID, importedPath, importedRun } from '../support/fixtures';
import { NOW, TODAY, connect, idOf, oneNewFile, setup } from './helpers';

const SAVED = NOW.toISOString();

test('logs gym, boxing and a run, and writes the exact files', async ({ page }) => {
  const { gh, consoleLines } = await setup(page);

  // Before the token: everything works locally, a card says how to connect.
  await expect(page.locator('.card.coach b').first()).toHaveText('Connecte tes données d’entraînement');
  await expect(page.locator('.pill').first()).toHaveText('Non connecté');
  await connect(page, gh);
  await expect(page.locator('.band h1')).toHaveText('Gym B + Boxe + Footing');
  await expect(page.locator('.pill').first()).toHaveText('Synchro à l’instant');
  gh.reset();

  // Gym B: type a weight, tick sets, finish.
  let before = gh.sessionPaths();
  await page.locator('button[data-a="start"][data-t="Gym B"]').click();
  await expect(page.locator('.ed-h b')).toHaveText('Gym B');
  await expect(page.locator('#ex0 .tip')).toHaveText('Claude : First squat day: pick a weight you could lift 10 times.');
  await expect(page.locator('#kg-1-0')).toHaveAttribute('placeholder', '30');
  await page.locator('#kg-0-0').fill('60');
  await expect(page.locator('#kg-0-2')).toHaveAttribute('placeholder', '60');
  await page.locator('button[data-a="all"][data-i="0"]').click();
  await page.locator('button[data-a="tick"][data-i="1"][data-j="0"]').click();
  await page.locator('button[data-a="all"][data-i="2"]').click();
  await expect(page.locator('#setc')).toHaveText('6 séries faites sur 7');
  await page.locator('button[data-a="finish"]').click();
  await expect(page.locator('#sheet-b h2')).toHaveText('Terminer Gym B');
  await page.locator('#sheet-b button[data-a="rpe"][data-v="7"]').click();
  await page.locator('#f-notes').fill('Felt strong.');
  await page.locator('button[data-a="save"]').click();
  await expect(page.locator('#toast')).toContainText('Enregistré : Gym B · 6 séries');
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
  await expect(page.locator('#toast')).toContainText('Noté : Boxe 20 min');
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
  await expect(page.locator('.chip.on')).toHaveText('Footing');
  await expect(page.locator('#r-km')).toHaveValue('6.5');
  await page.locator('#r-mm').fill('38');
  await page.locator('#r-ss').fill('05');
  await expect(page.locator('#pace')).toContainText('5:52');
  await expect(page.locator('#pace small')).toHaveText('Pile dans la zone facile');
  await page.locator('#r-hr').fill('141');
  await page.locator('button[data-a="rpe"][data-v="5"]').click();
  await page.locator('button[data-a="saverun"]').click();
  await expect(page.locator('#toast')).toContainText('Course enregistrée · 5:52 /km');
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
  await expect(page.locator('.plan b')).toHaveText(['Gym B · fait', 'Boxe · fait', 'Footing · fait']);
  await expect(page.locator('.wk div')).toContainText(['1/2', '1/2', '0/1', '1/3']);

  // Edit the gym session's date: same file, new content, "Update" commit.
  await page.locator('#nav button[data-v="log"]').click();
  await page.locator(`button[data-a="open"][data-id="${gymId}"]`).click();
  await expect(page.locator('.ed-h small')).toHaveText('Modification du mer. 16 déc.');
  await page.locator('button[data-a="finish"]').click();
  await page.locator('#f-date').fill('2026-12-15');
  await page.locator('button[data-a="save"]').click();
  await expect(page.locator('#toast')).toContainText('Modifications enregistrées');
  await expect.poll(() => gh.commits.length).toBe(4);
  expect(gh.commits[3]).toEqual({ op: 'put', path: gymPath, message: 'Update Gym B 2026-12-15' });
  expect(gh.text(gymPath)).toContain('"date": "2026-12-15",');
  expect(gh.sessionPaths().filter((p) => p.includes(gymId))).toEqual([gymPath]);

  // Delete the boxing session from History (two taps).
  await page.locator('#nav button[data-v="log"]').click();
  await page.locator(`button[data-a="open"][data-id="${boxId}"]`).click();
  await page.locator('button[data-a="qdel"]').click();
  await expect(page.locator('button[data-a="qdel"]')).toHaveText('Touche encore pour confirmer');
  await page.locator('button[data-a="qdel"]').click();
  await expect.poll(() => gh.text(boxPath)).toBeUndefined();
  expect(gh.commits[4]).toEqual({ op: 'delete', path: boxPath, message: `Delete Boxing ${TODAY}` });

  // The token never reached the console.
  expect(consoleLines.filter((l) => l.includes(gh.token))).toEqual([]);
  expect(consoleLines.filter((l) => l.startsWith('pageerror'))).toEqual([]);
});

test('an exercise has its own optional effort and note, saved with it', async ({ page }) => {
  const { gh } = await setup(page, { connect: true });
  const row = (i: number) => page.locator(`button[data-a="rate"][data-i="${i}"]`),
    rpe = (i: number, v: number) => page.locator(`button[data-a="xrpe"][data-i="${i}"][data-v="${v}"]`);
  await page.locator('button[data-a="start"][data-t="Gym B"]').click();
  await page.locator('#kg-0-0').fill('60');
  await page.locator('button[data-a="all"][data-i="0"]').click();
  await page.locator('button[data-a="all"][data-i="1"]').click();
  // The +2.5 kg button is gone.
  await expect(page.locator('#ex0 .ex-f button')).toHaveText(['+ Série', '− Série', '✓ Tout']);

  await expect(row(0)).toContainText('Effort et note');
  await expect(rpe(0, 8)).toHaveCount(0);
  await row(0).click();
  await rpe(0, 8).click();
  await rpe(0, 8.5).click();
  await expect(page.locator('#ex0 .chip.on')).toHaveText('8,5');
  await page.locator('#xn-0').fill('Dernière série lente');
  // Ticking a set meanwhile keeps the panel and what was typed.
  await page.locator('button[data-a="tick"][data-i="0"][data-j="2"]').click();
  await page.locator('button[data-a="tick"][data-i="0"][data-j="2"]').click();
  await expect(page.locator('#xn-0')).toHaveValue('Dernière série lente');
  await row(0).click();
  await expect(row(0).locator('.t')).toHaveText('Effort 8,5 · « Dernière série lente »');

  // It survives closing the app. A second tap on an effort takes it off.
  await page.reload();
  await page.locator('button[data-a="resume"]').click();
  await expect(row(0).locator('.t')).toHaveText('Effort 8,5 · « Dernière série lente »');
  await row(1).click();
  await rpe(1, 7).click();
  await rpe(1, 7).click();
  await expect(page.locator('#ex1 .chip.on')).toHaveCount(0);

  const before = gh.sessionPaths();
  await page.locator('button[data-a="finish"]').click();
  await page.locator('button[data-a="save"]').click();
  const path = await oneNewFile(gh, before);
  expect(gh.text(path)).toContain(`  "ex": [
    { "name": "Back squat", "unit": "reps", "sets": [{ "kg": 60, "reps": 6 }, { "kg": 60, "reps": 6 }, { "kg": 60, "reps": 6 }], "rpe": 8.5, "notes": "Dernière série lente" },
    { "name": "Leg curl", "unit": "reps", "sets": [{ "kg": 30, "reps": 12 }, { "kg": 30, "reps": 12 }] }
  ],
`);

  // Added afterwards, from History.
  await page.locator('#nav button[data-v="log"]').click();
  await page.locator(`button[data-a="open"][data-id="${idOf(path)}"]`).click();
  await expect(row(0).locator('.t')).toHaveText('Effort 8,5 · « Dernière série lente »');
  await row(1).click();
  await rpe(1, 6.5).click();
  await page.locator('button[data-a="finish"]').click();
  await page.locator('button[data-a="save"]').click();
  await expect.poll(() => gh.text(path)).toContain('{ "kg": 30, "reps": 12 }], "rpe": 6.5 }');
  expect(gh.text(path)).toContain('"rpe": 8.5, "notes": "Dernière série lente" },');
});

test('logs offline and syncs when the connection is back', async ({ page, context }) => {
  const { gh } = await setup(page, { connect: true });
  const pill = page.locator('.pill').first();

  // Phone offline: the session is kept and synced by itself when the connection comes back.
  let before = gh.sessionPaths();
  await context.setOffline(true);
  await expect(pill).toHaveText('Hors ligne');
  await page.locator('button[data-a="pick"][data-t="Other sport"]').click();
  await page.locator('button[data-a="qsport"][data-v="MTB"]').click();
  await page.locator('button[data-a="qmin"][data-v="90"]').click();
  await page.locator('button[data-a="qsave"]').click();
  await expect(page.locator('#toast')).toContainText('Noté : VTT 90 min');
  await expect(pill).toHaveText('Hors ligne · 1 en attente');
  expect(gh.sessionPaths()).toEqual(before);
  await context.setOffline(false);
  const path = await oneNewFile(gh, before);
  expect(gh.text(path)).toContain('"tpl": "MTB",');
  expect(gh.text(path)).toContain('"min": 90,');
  await expect(pill).toHaveText('Synchro à l’instant');

  // GitHub out of reach and the app closed: the change waits on the phone.
  before = gh.sessionPaths();
  gh.offline = true;
  await page.locator('button[data-a="box20"]').click();
  await expect(pill).toHaveText('Hors ligne · 1 en attente');
  await page.reload();
  await expect(pill).toHaveText('Hors ligne · 1 en attente');
  await expect(page.locator('.plan b').filter({ hasText: 'Boxe · fait' })).toHaveCount(1);
  gh.offline = false;
  await pill.click();
  const boxPath = await oneNewFile(gh, before);
  expect(gh.text(boxPath)).toContain('"kind": "box",');
  await expect(pill).toHaveText('Synchro à l’instant');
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
  await expect(page.locator('#ex0 .tip')).toHaveText('Claude : Heavy triples today.');
});

test('Android back closes sheets and leaves the workout screen instead of quitting', async ({ page }) => {
  await setup(page, { connect: true });
  const back = () => page.evaluate(() => history.back());

  await page.locator('button[data-a="pick"][data-t="Boxing"]').click();
  await expect(page.locator('#sheet')).toBeVisible();
  await back();
  await expect(page.locator('#sheet')).toBeHidden();
  await expect(page.locator('.band h1')).toHaveText('Gym B + Boxe + Footing');

  await page.locator('button[data-a="pick"][data-t="Gym A"]').click();
  await page.locator('button[data-a="tick"][data-i="0"][data-j="0"]').click();
  await page.locator('button[data-a="finish"]').click();
  await expect(page.locator('#sheet')).toBeVisible();
  await back();
  await expect(page.locator('#sheet')).toBeHidden();
  await expect(page.locator('.ed-h b')).toHaveText('Gym A');
  await back();
  await expect(page.locator('.resume b')).toHaveText('Gym A en cours');
  await expect(page.locator('.resume small').first()).toContainText('1 série faite sur 11');

  // The draft survives closing the app.
  await page.reload();
  await expect(page.locator('.resume b')).toHaveText('Gym A en cours');

  await page.locator('#nav button[data-v="stats"]').click();
  await expect(page.locator('.band h1')).toHaveText('Progrès');
  await back();
  await expect(page.locator('.resume b')).toHaveText('Gym A en cours');
});

test('the exercise picker: groups, search, several at once, a new name, and Back', async ({ page }) => {
  await setup(page, { connect: true });
  const back = () => page.evaluate(() => history.back());
  const sheet = page.locator('#sheet-b.pk');
  const rows = page.locator('#pk-l .pkr b');
  const row = (n: string) => page.locator(`#pk-l button[data-a="pksel"][data-n="${n}"]`);
  const foot = page.locator('#pk-f');

  await page.locator('button[data-a="pick"][data-t="Free"]').click();
  await expect(page.locator('.ed-h b')).toHaveText('Séance libre');
  await expect(page.locator('#exs .empty')).toHaveText('Pas encore d’exercice. Ajoutes-en un ci-dessous.');
  await page.locator('button[data-a="pkopen"]').click();
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('h2')).toHaveText('Ajouter des exercices');
  await expect(page.locator('#pk-g .chip')).toHaveText(['Récents', 'Gym A', 'Gym B', 'Cal push', 'Autres', 'Tous']);
  await expect(page.locator('#pk-g .chip.on')).toHaveText('Récents');
  await expect(rows.first()).toHaveText('Wall handstand hold');
  await expect(foot).toHaveText('Touche les exercices pour les choisir, plusieurs à la fois si tu veux.');

  // A template's names, with the last time or the template's target.
  await page.locator('#pk-g button[data-v="t:Gym B"]').click();
  await expect(rows).toHaveText(['Back squat', 'Leg curl', "Farmer's carry"]);
  await expect(row('Back squat').locator('small')).toHaveText('3 × 6 · Gym B');
  await expect(row('Leg curl').locator('small')).toContainText('9 déc.');
  await row('Back squat').click();
  await expect(row('Back squat')).toHaveAttribute('aria-pressed', 'true');
  await expect(foot.locator('.pk-s')).toHaveText('Back squat');
  await expect(foot.locator('button')).toHaveText('Ajouter 1 exercice');

  // The search: case and accents aside, the groups hidden; a second tap unpicks.
  await page.locator('#pk-q').fill('DIP');
  await expect(page.locator('#pk-g')).toBeHidden();
  await expect(rows).toHaveText(['Dip', 'Dips', 'Dips lestés']);
  await expect(page.locator('#pk-l [data-a="pknew"]')).toHaveCount(0);
  await row('Dip').click();
  await expect(foot.locator('button')).toHaveText('Ajouter 2 exercices');
  await row('Dip').click();
  await expect(foot.locator('button')).toHaveText('Ajouter 1 exercice');

  // A name that matches nothing becomes a new exercise.
  await page.locator('#pk-q').fill('pompes   diamant');
  await expect(page.locator('#pk-l .empty')).toHaveText('Aucun exercice trouvé.');
  await expect(page.locator('#pk-l [data-a="pknew"] b')).toHaveText('+ Créer « Pompes diamant »');
  await page.locator('#pk-l [data-a="pknew"]').click();
  await expect(page.locator('#pk-q')).toHaveValue('');
  await expect(page.locator('#pk-g')).toBeVisible();

  // Enter picks the only result.
  await page.locator('#pk-q').fill('face');
  await page.locator('#pk-q').press('Enter');
  await expect(page.locator('#pk-q')).toHaveValue('');
  await expect(foot.locator('.pk-s')).toHaveText('Back squat, Pompes diamant, Face pull');

  // The × empties the search.
  await page.locator('#pk-q').fill('row');
  await page.locator('#pk-x').click();
  await expect(page.locator('#pk-q')).toHaveValue('');
  await expect(page.locator('#pk-x')).toBeHidden();

  // Added in the order picked, with the template's target and rest for Back squat.
  await foot.locator('button[data-a="pkadd"]').click();
  await expect(page.locator('#sheet')).toBeHidden();
  await expect(page.locator('#exs .ex h3')).toHaveText(['Back squat', 'Pompes diamant', 'Face pull']);
  await expect(page.locator('#ex0 .ex-h small').first()).toHaveText('3 × 6 · repos 2–3\'');
  await expect(page.locator('#setc')).toHaveText('0 série faite sur 8');

  // Opens on the group shown last; names in the workout say so. Back and Retour close it.
  await page.locator('button[data-a="pkopen"]').click();
  await expect(page.locator('#pk-g .chip.on')).toHaveText('Gym B');
  await expect(row('Back squat').locator('small')).toHaveText('Déjà dans la séance · 3 × 6 · Gym B');
  await expect(row('Back squat')).toHaveAttribute('aria-pressed', 'false');
  await back();
  await expect(page.locator('#sheet')).toBeHidden();
  await expect(page.locator('.ed-h b')).toHaveText('Séance libre');
  await page.locator('button[data-a="pkopen"]').click();
  await page.locator('#sheet-b button[data-a="pkclose"]').click();
  await expect(page.locator('#sheet')).toBeHidden();
  await expect(page.locator('#exs .ex')).toHaveCount(3);
  await back();
  await expect(page.locator('.resume b')).toHaveText('Séance libre en cours');
});

test('Import from Garmin brings the run in, then Add effort rates it', async ({ page }) => {
  const { gh, consoleLines } = await setup(page, { connect: true, importer: true });
  const path = importedPath(TODAY);
  // The fake workflow run completes at the app's first look (2 s after the start).
  gh.runSteps = 1;

  // The run screen offers the import; the workflow "commits" the run when it completes.
  await page.locator('button[data-a="run"][data-r="Easy"]').click();
  await expect(page.locator('#imp b')).toHaveText('Couru avec ta montre ?');
  gh.reset();
  gh.onRunComplete = () => gh.write(path, importedRun(TODAY));
  await page.locator('button[data-a="import"]').click();
  await expect(page.locator('button[data-a="import"]')).toBeDisabled();
  await expect(page.locator('#imp .smsg')).toHaveText('Import depuis Garmin… environ une minute.');
  await expect(page.locator('#toast')).toContainText('Course importée : Fractionné', { timeout: 10_000 });
  expect(gh.calls.find((c) => c.method === 'POST')).toMatchObject({
    path: '/actions/workflows/import-runs.yml/dispatches',
    ref: 'main',
  });

  // The empty run form is gone; Today has the run, and its card asks for the effort.
  await expect(page.locator('.band h1')).toHaveText('Gym B + Boxe + Footing');
  await expect(page.locator('.resume')).toHaveCount(0);
  const card = page.locator('.card.plan', { hasText: 'Fractionné · fait' });
  await expect(card.locator('small')).toHaveText('6 × 800 m, moy. 3:03 · 3:49 /km · FC 168');
  await card.locator(`button[data-a="open"][data-id="${IMPORTED_ID}"]`).click();
  await expect(page.locator('.ed-h small')).toHaveText('Modification du mer. 16 déc.');
  await expect(page.locator('#imp')).toHaveCount(0);
  await expect(page.locator('.planl').first()).toHaveText('Depuis ta montre : « Intervals 6x800 », 9,84 km en 46:35.');
  await expect(page.locator('.wst div')).toHaveText(['151FC moy.', '178FC max', '171Pas/min', '42D+ (m)', '39D− (m)']);
  await expect(page.locator('.laps table')).toBeHidden();
  await page.locator('.laps summary').click();
  await expect(page.locator('.laps th')).toHaveText(['Distance', 'Allure', 'FC', 'Max', 'Pas', 'Dén.']);
  await expect(page.locator('.laps tbody tr').first().locator('td')).toHaveText(['801 m', '3:47', '162', '170', '180', '−4']);
  await page.locator('button[data-a="rpe"][data-v="8"]').click();
  await page.locator('button[data-a="saverun"]').click();
  await expect(page.locator('#toast')).toContainText('Modifications enregistrées');

  // Same file, only the effort and savedAt changed: the watch record stays.
  await expect.poll(() => gh.text(path)).toBe(importedRun(TODAY, 8, SAVED));
  expect(gh.commits.at(-1)).toEqual({ op: 'put', path, message: `Update Intervals run ${TODAY}` });
  await expect(card.locator('button[data-a="open"]')).toHaveText('Modifier');
  expect(consoleLines.filter((l) => l.includes(gh.token))).toEqual([]);
});

test('the planned run on Today is imported from its own card', async ({ page }) => {
  const { gh } = await setup(page, { connect: true, importer: true });
  gh.runSteps = 1;
  const card = page.locator('.card.plan', { hasText: 'Footing' }),
    imp = card.locator('button[data-a="import"]');
  await expect(page.locator('button[data-a="import"]')).toHaveCount(1);
  await expect(imp).toHaveText('Importer depuis Garmin');

  // Typing it is still possible; the form left empty goes when the run comes in.
  await card.locator('button[data-a="run"]').click();
  await expect(page.locator('.chip.on')).toHaveText('Footing');
  await page.locator('button[data-a="leave"]').click();
  await expect(page.locator('.resume')).toHaveCount(1);

  // Nothing on Garmin yet, then only an older run: the card says so and stays.
  await imp.click();
  await expect(imp).toBeDisabled();
  await expect(card.locator('.smsg')).toHaveText('Import depuis Garmin… environ une minute.');
  await expect(card.locator('.smsg')).toHaveText(/^Pas encore de nouvelle course sur Garmin/, { timeout: 10_000 });
  await page.locator('#nav button[data-v="log"]').click();
  await page.locator('#nav button[data-v="today"]').click();
  await expect(card.locator('.smsg')).toHaveCount(0);
  const older = importedRun('2026-12-15').replaceAll(IMPORTED_ID, 'i4001');
  gh.onRunComplete = () => gh.write('sessions/2026/2026-12-15_i4001.json', older);
  await imp.click();
  await expect(card.locator('.smsg')).toHaveText('La course du jour n’est pas encore sur Garmin. Réessaie dans une minute.', { timeout: 10_000 });
  await expect(page.locator('.resume')).toHaveCount(0);

  // Today's run: the card turns into the run, and asks for the effort.
  gh.onRunComplete = () => gh.write(importedPath(TODAY), importedRun(TODAY));
  await imp.click();
  const done = page.locator('.card.plan', { hasText: 'Fractionné · fait' });
  await expect(done.locator('button[data-a="open"]')).toHaveText('Noter l’effort', { timeout: 10_000 });
  await expect(page.locator('button[data-a="import"]')).toHaveCount(0);
});

test('Import from Garmin says what to fix, and shows only when the repo has the import', async ({ page }) => {
  const { gh } = await setup(page, { connect: true, importer: true });
  gh.runSteps = 1;

  // Settings: its own section, here with a token that can't start workflows.
  await page.locator('#nav button[data-v="set"]').click();
  await expect(page.locator('h2.sec').filter({ hasText: 'Courses de ta montre' })).toHaveCount(1);
  gh.rules.push({ path: /^\/actions\//, status: 403, body: { message: 'Resource not accessible by personal access token' } });
  await page.locator('button[data-a="import"]').click();
  await expect(page.locator('#imp .smsg.bad')).toHaveText(
    'Le token ne peut pas lancer l’import. Sur GitHub, donne-lui Actions: Read and write pour training-data, puis réessaie.',
  );

  // A run that fails links to its log; nothing new keeps the form.
  gh.runConclusion = 'failure';
  await page.locator('button[data-a="import"]').click();
  await expect(page.locator('#imp .smsg.bad')).toHaveText('L’import a échoué sur GitHub. Son journal dit pourquoi.', { timeout: 10_000 });
  await expect(page.locator('#imp a')).toHaveAttribute('href', 'https://github.com/tester/training-data/actions/runs/9001');
  gh.runConclusion = 'success';
  await page.locator('#nav button[data-v="today"]').click();
  await page.locator('button[data-a="run"][data-r="Easy"]').click();
  await expect(page.locator('#imp .smsg')).toHaveCount(0);
  await page.locator('#r-mm').fill('40');
  await page.locator('button[data-a="import"]').click();
  await expect(page.locator('#imp .smsg')).toHaveText('Pas encore de nouvelle course sur Garmin. La montre a-t-elle synchronisé ? Réessaie dans une minute.', {
    timeout: 10_000,
  });
  await expect(page.locator('#r-mm')).toHaveValue('40');

  // Without the workflow in the repo, neither the card nor the section shows.
  gh.remove('.github/workflows/import-runs.yml');
  await page.locator('button[data-a="leave"]').click();
  await page.locator('.pill').first().click();
  await expect(page.locator('.pill').first()).toHaveText('Synchro à l’instant');
  await page.locator('button[data-a="resume"]').click();
  await expect(page.locator('.ed-h b')).toHaveText('Course');
  await expect(page.locator('#imp')).toHaveCount(0);
  await page.locator('button[data-a="leave"]').click();
  await page.locator('#nav button[data-v="set"]').click();
  await expect(page.locator('h2.sec').filter({ hasText: 'Courses de ta montre' })).toHaveCount(0);
});

test('French by default; Settings switch to English, kept on the phone, and back', async ({ page }) => {
  const { gh } = await setup(page, { connect: true });
  const nav = page.locator('#nav button'),
    html = page.locator('html');
  await expect(html).toHaveAttribute('lang', 'fr');
  await expect(page).toHaveTitle('Suivi d’entraînement');
  await expect(nav).toHaveText(['Aujourd’hui', 'Historique', 'Progrès', 'Réglages']);
  await expect(page.locator('h2.sec').first()).toHaveText('Prévu aujourd’hui');

  await page.locator('#nav button[data-v="set"]').click();
  const fr = page.locator('button[data-a="lang"][data-v="fr"]'),
    en = page.locator('button[data-a="lang"][data-v="en"]');
  await expect(fr).toHaveAttribute('aria-checked', 'true');
  await en.click();
  await expect(en).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.band h1')).toHaveText('Settings');
  await expect(nav).toHaveText(['Today', 'History', 'Progress', 'Settings']);
  await expect(html).toHaveAttribute('lang', 'en');
  await expect(page).toHaveTitle('Training tracker');

  // Kept on this phone: English after a restart, with the run types and dates in English too.
  await page.reload();
  await expect(page.locator('.band h1')).toHaveText('Gym B + Boxing + Easy');
  await expect(page.locator('.pill').first()).toHaveText('Synced just now');
  await expect(nav).toHaveText(['Today', 'History', 'Progress', 'Settings']);
  await page.locator('button[data-a="run"][data-r="Easy"]').click();
  await expect(page.locator('.chip.on')).toHaveText('Easy');
  await page.locator('#r-mm').fill('38');
  await page.locator('#r-ss').fill('05');
  await expect(page.locator('#pace small')).toHaveText('Right in the easy zone');
  await page.locator('button[data-a="leave"]').click();
  await expect(page.locator('.resume b')).toHaveText('Run in progress');

  // The language changes the screens, not the data: a session logged in English is the same file.
  const before = gh.sessionPaths();
  await page.locator('button[data-a="box20"]').click();
  await expect(page.locator('#toast')).toContainText('Boxing 20 min logged');
  const path = await oneNewFile(gh, before);
  expect(gh.text(path)).toContain('"tpl": "Boxing",');
  expect(gh.commits.at(-1)?.message).toBe(`Log Boxing ${TODAY}`);

  await page.locator('#nav button[data-v="set"]').click();
  await page.locator('button[data-a="lang"][data-v="fr"]').click();
  await expect(page.locator('.band h1')).toHaveText('Réglages');
  await expect(nav).toHaveText(['Aujourd’hui', 'Historique', 'Progrès', 'Réglages']);
  await page.reload();
  await expect(page.locator('.band h1')).toHaveText('Gym B + Boxe + Footing');
});
