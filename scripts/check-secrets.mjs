// Fails if anything that gets published holds a GitHub token or personal data: the files git
// would commit, and everything in dist/. Runs in CI and locally.
// Personal markers exist only on the owner's computer: the global git email, the session ids and
// longer texts of the real data in data-repo/ (git-ignored), and the lines of .private-markers
// (git-ignored, optional). Findings name the file and the kind of marker, never the text.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';

const TOKENS = [/\bgh[pousr]_[A-Za-z0-9]{30,}/, /\bgithub_pat_[A-Za-z0-9_]{30,}/];
// Text the app itself uses that also appears in the real coach.json.
const ALLOWED = new Set(['Add your own exercises']);

const walk = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

function git(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

/** Personal markers: { label, text }. */
function markers() {
  const out = [];
  const email = (git(['config', '--global', 'user.email']) ?? '').trim();
  if (email.includes('@') && !email.endsWith('users.noreply.github.com')) out.push({ label: 'your git email', text: email });
  if (existsSync('data-repo')) {
    for (const f of walk('data-repo').filter((p) => p.endsWith('.json'))) {
      const id = /_([^/_]+)\.json$/.exec(basename(f))?.[1];
      if (id) out.push({ label: 'a real session id', text: id });
    }
    const strings = (o) =>
      typeof o === 'string' ? [o] : o && typeof o === 'object' ? Object.values(o).flatMap(strings) : [];
    for (const f of walk('data-repo').filter((p) => p.endsWith('.json'))) {
      const isCoach = basename(f) === 'coach.json';
      for (const s of strings(JSON.parse(readFileSync(f, 'utf8'))))
        if (s.length >= (isCoach ? 20 : 12) && !ALLOWED.has(s))
          out.push({ label: isCoach ? 'text from the real coach.json' : 'text from a real session', text: s });
    }
  }
  if (existsSync('.private-markers'))
    readFileSync('.private-markers', 'utf8')
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
      .forEach((text) => out.push({ label: 'a line of .private-markers', text }));
  return out;
}

const tracked = git(['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
if (tracked === null) {
  console.error('check-secrets: run it inside the git repo.');
  process.exit(2);
}
const files = [
  ...tracked.split('\0').filter((p) => p && existsSync(p)),
  ...(existsSync('dist') ? walk('dist') : []),
];
const marks = markers();
const found = [];
for (const f of files) {
  const buf = readFileSync(f);
  if (buf.includes(0)) continue; // binary
  const text = buf.toString('utf8');
  for (const re of TOKENS) if (re.test(text)) found.push(`${f}: something that looks like a GitHub token`);
  for (const m of marks) if (text.includes(m.text)) found.push(`${f}: ${m.label}`);
}
if (found.length) {
  console.error('Personal data or secrets in files that get published:\n  ' + [...new Set(found)].join('\n  '));
  process.exit(1);
}
console.log(`check-secrets: ${files.length} files clean (${marks.length} personal markers checked).`);
