// Invented test data in the same shape and layout as the real training-data repo.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeCoach } from '../../src/core/coach';
import { idFromPath, normalizeSession, sortSessions } from '../../src/core/session';
import type { Coach, Session } from '../../src/core/types';

const here = dirname(fileURLToPath(import.meta.url));
export const FIXTURES = join(here, '..', 'fixtures');
/** The real seed data, present only on the owner's computer (git-ignored). */
export const REAL_DATA = join(here, '..', '..', 'data-repo');

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** Repo files as { path, text }, paths relative to the repo root. */
export function repoFiles(root: string = FIXTURES): { path: string; text: string }[] {
  return walk(root)
    .filter((p) => p.endsWith('.json'))
    .map((p) => ({ path: relative(root, p), text: readFileSync(p, 'utf8') }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

export const coachText = (): string => readFileSync(join(FIXTURES, 'coach.json'), 'utf8');
export const fixtureCoach = (): Coach => normalizeCoach(JSON.parse(coachText()));

export function fixtureSessions(): Session[] {
  return sortSessions(
    repoFiles()
      .filter((f) => f.path.startsWith('sessions/'))
      .map((f) => normalizeSession(JSON.parse(f.text), idFromPath(f.path)))
      .filter((s): s is Session => !!s),
  );
}

/** The run import's workflow file in training-data: the app offers "Import from Garmin" when it is there. */
export const importerFile = (): { path: string; text: string } => ({
  path: '.github/workflows/import-runs.yml',
  text: 'name: Import runs\non: workflow_dispatch\n',
});

export const IMPORTED_ID = 'i5001';
export const importedPath = (date: string): string => `sessions/${date.slice(0, 4)}/${date}_${IMPORTED_ID}.json`;

/** An invented run as the training-data import writes it: Intervals with its `watch` record. */
export function importedRun(date: string, rpe: number | null = null, savedAt = '2026-12-16T16:50:00.000Z'): string {
  return `{
  "v": 1,
  "id": "${IMPORTED_ID}",
  "kind": "run",
  "tpl": "Run",
  "date": "${date}",
  "min": 47,
  "rpe": ${rpe},
  "notes": "",
  "run": { "type": "Intervals", "reps": 6, "km": 0.8, "sec": 183, "hr": 168 },
  "watch": { "name": "Intervals 6x800", "start": "17:02", "km": 9.84, "sec": 2795, "hr": 151, "hrMax": 178, "cad": 171, "up": 42, "down": 39, "work": [{ "m": 801, "sec": 182, "hr": 162, "hrMax": 170, "cad": 180, "up": 3, "net": -4 }, { "m": 798, "sec": 183, "hr": 166, "hrMax": 174, "cad": 178, "up": 6, "net": 5 }] },
  "savedAt": "${savedAt}"
}
`;
}
