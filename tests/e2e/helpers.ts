import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { FakeGitHub } from '../support/fake-github';
import { importerFile, repoFiles } from '../support/fixtures';

/** Wednesday 16 Dec 2026, 18:00 in Paris. The fixture plan has Gym B, Boxing and an Easy run that day. */
export const NOW = new Date('2026-12-16T17:00:00.000Z');
export const TODAY = '2026-12-16';

export interface Setup {
  gh: FakeGitHub;
  /** Everything the page printed to the console. */
  consoleLines: string[];
}

/**
 * Fixed clock, a fake GitHub with the fixture repo behind api.github.com, then the app.
 * `clock: 'fake'` installs a clock that tests move with page.clock (for timers) instead.
 * `importer` puts the run import's workflow in the repo, so the app offers Import from Garmin.
 * `path` opens another address than the app's, such as a setup link (`./?theme=purple`).
 */
export async function setup(
  page: Page,
  opts: { connect?: boolean; clock?: 'fixed' | 'fake'; importer?: boolean; path?: string } = {},
): Promise<Setup> {
  const gh = new FakeGitHub(opts.importer ? [...repoFiles(), importerFile()] : repoFiles());
  const consoleLines: string[] = [];
  page.on('console', (m) => consoleLines.push(m.text()));
  page.on('pageerror', (e) => consoleLines.push('pageerror: ' + e.message));
  if (opts.clock === 'fake') await page.clock.install({ time: NOW });
  else await page.clock.setFixedTime(NOW);
  await page.route('https://api.github.com/**', async (route) => {
    const req = route.request();
    if (req.url().includes(gh.token)) throw new Error('The token must never be in a URL');
    if (gh.offline) return route.abort('internetdisconnected');
    const r = await gh.handle({ method: req.method(), url: req.url(), headers: req.headers(), body: req.postData() });
    await route.fulfill({ status: r.status, headers: r.headers, body: r.body });
  });
  await page.goto(opts.path ?? './');
  await expect(page.locator('.band h1')).not.toHaveText('Chargement de ta semaine…');
  if (opts.connect) await connect(page, gh);
  return { gh, consoleLines };
}

/** Settings → owner, token → Save, then back to Today. */
export async function connect(page: Page, gh: FakeGitHub): Promise<void> {
  await page.locator('#nav button[data-v="set"]').click();
  await page.locator('#s-owner').fill(gh.owner);
  await expect(page.locator('#s-repo')).toHaveValue('training-data');
  await page.locator('#s-token').fill(gh.token);
  await page.locator('button[data-a="ssave"]').click();
  await expect(page.locator('#s-msg')).toHaveText('Enregistré et synchronisé.');
  await page.locator('#nav button[data-v="today"]').click();
}

/** Session files that appeared since `before`. */
export const added = (gh: FakeGitHub, before: string[]): string[] => gh.sessionPaths().filter((p) => !before.includes(p));

export const idOf = (path: string): string => /_([^/_]+)\.json$/.exec(path)?.[1] ?? '';

/** Waits for exactly one new session file and returns its path. */
export async function oneNewFile(gh: FakeGitHub, before: string[]): Promise<string> {
  await expect.poll(() => added(gh, before).length, { message: 'one new file on GitHub' }).toBe(1);
  return added(gh, before)[0] as string;
}

export interface Finger {
  down(x: number, y: number): Promise<void>;
  /** In a few steps, like a real one. */
  move(x: number, y: number): Promise<void>;
  up(): Promise<void>;
}

/** Real touches, through the browser's own scrolling and gestures. */
export async function finger(page: Page): Promise<Finger> {
  const cdp = await page.context().newCDPSession(page);
  let at = { x: 0, y: 0 };
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd'): Promise<unknown> =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [at] });
  return {
    async down(x, y) {
      at = { x, y };
      await send('touchStart');
    },
    async move(x, y) {
      const from = at;
      for (let k = 1; k <= 8; k++) {
        at = { x: from.x + ((x - from.x) * k) / 8, y: from.y + ((y - from.y) * k) / 8 };
        await send('touchMove');
      }
    },
    async up() {
      await send('touchEnd');
    },
  };
}

/** The middle of an element on the screen. */
export async function middle(l: Locator): Promise<{ x: number; y: number }> {
  const b = await l.boundingBox();
  if (!b) throw new Error('Not on the page');
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
