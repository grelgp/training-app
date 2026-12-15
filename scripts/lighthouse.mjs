// Lighthouse PWA audit of the built app. Lighthouse 12 dropped the PWA category, so this runs
// version 11 through npx (downloaded on first use). Run `npm run build` first.
// Chrome comes from CHROME_PATH, else /usr/bin/chromium.

import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';

const PORT = 4174;
const URL = `http://localhost:${PORT}/training-app/`;
const OUT = '.lighthouse/pwa.json';
const chrome = process.env.CHROME_PATH ?? (existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined);

if (!existsSync('dist/index.html')) {
  console.error('No build found: run `npm run build` first.');
  process.exit(1);
}

const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
let failed = false;
try {
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(URL)).ok) break;
    } catch {
      /* not up yet */
    }
    if (i > 50) throw new Error('vite preview did not start');
    await new Promise((r) => setTimeout(r, 200));
  }
  mkdirSync('.lighthouse', { recursive: true });
  execFileSync(
    'npx',
    [
      '-y',
      'lighthouse@11.7.1',
      URL,
      '--only-categories=pwa',
      '--form-factor=mobile',
      '--output=json',
      `--output-path=${OUT}`,
      '--chrome-flags=--headless=new --no-first-run',
      '--quiet',
    ],
    { stdio: 'inherit', env: chrome ? { ...process.env, CHROME_PATH: chrome } : process.env },
  );
  const report = JSON.parse(readFileSync(OUT, 'utf8'));
  for (const ref of report.categories.pwa.auditRefs) {
    const a = report.audits[ref.id];
    if (a.scoreDisplayMode === 'manual' || a.scoreDisplayMode === 'notApplicable') continue;
    const ok = a.score === 1;
    if (!ok && ref.group === 'pwa-installable') failed = true;
    console.log(`${ok ? 'pass' : 'FAIL'}  ${a.title}`);
  }
  console.log(failed ? '\nNot installable: see above.' : '\nInstallable. Full report: ' + OUT);
} finally {
  server.kill();
}
process.exit(failed ? 1 : 0);
