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
