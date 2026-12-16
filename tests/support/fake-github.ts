// An in-memory stand-in for the parts of the GitHub REST API the app uses, with the same
// sha rules as the contents API. Used by the Vitest sync tests and by Playwright (page.route).

import { createHash } from 'node:crypto';

export interface FakeRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body?: string | null;
}

export interface FakeResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface Call {
  method: string;
  /** Path after /repos/{owner}/{repo}, e.g. "/contents/sessions/2026/x.json". */
  path: string;
  status: number;
  /** Commit message, for writes. */
  message?: string;
  /** sha sent with a write. */
  sha?: string;
  /** Branch sent with a workflow dispatch. */
  ref?: string;
}

/** A workflow run started by a dispatch. */
export interface FakeRun {
  id: number;
  workflow: string;
  status: 'queued' | 'in_progress' | 'completed';
  conclusion: string | null;
  html_url: string;
  /** Looks at the runs list left before it completes. */
  left: number;
}

export interface Rule {
  method?: string;
  path?: RegExp;
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
  /** How many requests this rule answers (default 1). */
  times?: number;
}

/** Git's blob sha: sha1("blob <bytes>\0" + content). */
export const gitSha = (text: string): string =>
  createHash('sha1').update(`blob ${Buffer.byteLength(text)}\0`).update(text).digest('hex');

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type, accept, x-github-api-version',
  'access-control-allow-methods': 'GET, PUT, POST, DELETE, OPTIONS',
};

export class FakeGitHub {
  readonly files = new Map<string, { text: string; sha: string }>();
  private readonly blobs = new Map<string, string>();
  readonly calls: Call[] = [];
  readonly commits: { op: 'put' | 'delete'; path: string; message: string }[] = [];
  readonly rules: Rule[] = [];
  token = 'test-token-not-real';
  owner = 'tester';
  repo = 'training-data';
  isPrivate = true;
  offline = false;
  /** Runs just before a write is applied, to simulate something happening during a push. */
  beforeWrite?: (path: string, method: string) => void | Promise<void>;
  /** Workflow runs, newest last. A dispatch adds one; it completes after `runSteps` looks. */
  readonly runs: FakeRun[] = [];
  runSteps = 2;
  runConclusion = 'success';
  /** What a dispatched run does when it completes, like committing imported sessions. */
  onRunComplete?: (run: FakeRun) => void;

  constructor(files: { path: string; text: string }[] = []) {
    for (const f of files) this.write(f.path, f.text);
  }

  write(path: string, text: string): string {
    const sha = gitSha(text);
    this.files.set(path, { text, sha });
    this.blobs.set(sha, text);
    return sha;
  }

  remove(path: string): void {
    this.files.delete(path);
  }

  text(path: string): string | undefined {
    return this.files.get(path)?.text;
  }

  sha(path: string): string | undefined {
    return this.files.get(path)?.sha;
  }

  sessionPaths(): string[] {
    return [...this.files.keys()].filter((p) => p.startsWith('sessions/')).sort();
  }

  /** Calls since the last reset, as "METHOD path". */
  log(): string[] {
    return this.calls.map((c) => `${c.method} ${c.path}`);
  }

  reset(): void {
    this.calls.length = 0;
    this.commits.length = 0;
  }

  private res(status: number, body: unknown, headers: Record<string, string> = {}): FakeResponse {
    return {
      status,
      headers: { 'content-type': 'application/json; charset=utf-8', 'x-ratelimit-remaining': '4999', ...CORS, ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    };
  }

  async handle(req: FakeRequest): Promise<FakeResponse> {
    const method = req.method.toUpperCase();
    if (method === 'OPTIONS') return { status: 204, headers: { ...CORS }, body: '' };
    const u = new URL(req.url);
    const m = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(u.pathname);
    const path = (m?.[3] ?? '') + u.search;
    const out = await this.route(method, req, m, path);
    const body = req.body ? (JSON.parse(req.body) as { message?: string; sha?: string; ref?: string }) : {};
    const call: Call = { method, path: decodeURIComponent(path), status: out.status };
    if (body.message) call.message = body.message;
    if (body.sha) call.sha = body.sha;
    if (body.ref) call.ref = body.ref;
    this.calls.push(call);
    return out;
  }

  private async route(method: string, req: FakeRequest, m: RegExpExecArray | null, path: string): Promise<FakeResponse> {
    const auth = req.headers.authorization ?? req.headers.Authorization;
    if (auth !== 'Bearer ' + this.token) return this.res(401, { message: 'Bad credentials' });
    if (!m || decodeURIComponent(m[1] ?? '') !== this.owner || decodeURIComponent(m[2] ?? '') !== this.repo)
      return this.res(404, { message: 'Not Found' });
    const rule = this.rules.find((r) => (!r.method || r.method === method) && (!r.path || r.path.test(decodeURIComponent(path))));
    if (rule) {
      rule.times = (rule.times ?? 1) - 1;
      if (rule.times <= 0) this.rules.splice(this.rules.indexOf(rule), 1);
      return this.res(rule.status, rule.body ?? { message: 'Forced ' + rule.status }, rule.headers);
    }
    if (method === 'GET' && path === '')
      return this.res(200, { full_name: `${this.owner}/${this.repo}`, private: this.isPrivate, default_branch: 'main' });
    if (method === 'GET' && path === '/git/trees/HEAD?recursive=1') {
      if (!this.files.size) return this.res(409, { message: 'Git Repository is empty.' });
      const dirs = new Set<string>();
      for (const p of this.files.keys()) {
        const parts = p.split('/');
        for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
      }
      const tree = [
        ...[...dirs].map((p) => ({ path: p, mode: '040000', type: 'tree', sha: gitSha('dir:' + p) })),
        ...[...this.files].map(([p, f]) => ({ path: p, mode: '100644', type: 'blob', sha: f.sha, size: f.text.length })),
      ].sort((a, b) => a.path.localeCompare(b.path));
      return this.res(200, { sha: gitSha([...this.files.values()].map((f) => f.sha).join()), tree, truncated: false });
    }
    const blob = /^\/git\/blobs\/([0-9a-f]+)$/.exec(path);
    if (method === 'GET' && blob) {
      const text = this.blobs.get(blob[1] as string);
      if (text === undefined) return this.res(404, { message: 'Not Found' });
      if ((req.headers.accept ?? '').includes('raw'))
        return this.res(200, text, { 'content-type': 'application/vnd.github.raw+json; charset=utf-8' });
      return this.res(200, { sha: blob[1], encoding: 'base64', content: Buffer.from(text).toString('base64') });
    }
    const wf = /^\/actions\/workflows\/([^/?]+)\/(runs|dispatches)(\?.*)?$/.exec(path);
    if (wf) {
      const name = decodeURIComponent(wf[1] as string);
      if (!this.files.has('.github/workflows/' + name)) return this.res(404, { message: 'Not Found' });
      if (method === 'POST' && wf[2] === 'dispatches') {
        const id = 9000 + this.runs.length + 1;
        this.runs.push({ id, workflow: name, status: 'queued', conclusion: null, html_url: `https://github.com/${this.owner}/${this.repo}/actions/runs/${id}`, left: this.runSteps });
        return { status: 204, headers: { ...CORS }, body: '' };
      }
      if (method === 'GET' && wf[2] === 'runs') {
        for (const r of this.runs)
          if (r.status !== 'completed' && --r.left <= 0) {
            r.status = 'completed';
            r.conclusion = this.runConclusion;
            this.onRunComplete?.(r);
          } else if (r.status === 'queued') r.status = 'in_progress';
        const list = this.runs.filter((r) => r.workflow === name).reverse();
        return this.res(200, { total_count: list.length, workflow_runs: list.map(({ left: _left, ...r }) => ({ ...r, event: 'workflow_dispatch' })) });
      }
    }
    const cm = /^\/contents\/(.+)$/.exec(path);
    if (cm) {
      const file = decodeURIComponent(cm[1] as string);
      const cur = this.files.get(file);
      if (method === 'GET')
        return cur
          ? this.res(200, { type: 'file', path: file, sha: cur.sha, content: Buffer.from(cur.text).toString('base64') })
          : this.res(404, { message: 'Not Found' });
      const body = JSON.parse(req.body ?? '{}') as { message?: string; content?: string; sha?: string };
      await this.beforeWrite?.(file, method);
      const now = this.files.get(file);
      if (method === 'PUT') {
        if (now && !body.sha) return this.res(422, { message: 'Invalid request.\n\n"sha" wasn\'t supplied.' });
        if (now && body.sha !== now.sha) return this.res(409, { message: `${file} does not match ${body.sha}` });
        if (!now && body.sha) return this.res(422, { message: `sha does not match: ${file} does not exist` });
        const sha = this.write(file, Buffer.from(body.content ?? '', 'base64').toString('utf8'));
        this.commits.push({ op: 'put', path: file, message: body.message ?? '' });
        return this.res(now ? 200 : 201, { content: { path: file, sha }, commit: { message: body.message } });
      }
      if (method === 'DELETE') {
        if (!now) return this.res(404, { message: 'Not Found' });
        if (body.sha !== now.sha) return this.res(409, { message: `${file} does not match ${body.sha}` });
        this.files.delete(file);
        this.commits.push({ op: 'delete', path: file, message: body.message ?? '' });
        return this.res(200, { content: null, commit: { message: body.message } });
      }
    }
    return this.res(404, { message: 'Not Found' });
  }

  /** A fetch() for Vitest. */
  readonly fetch = async (input: string, init: RequestInit): Promise<Response> => {
    if (this.offline) throw new TypeError('Failed to fetch');
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((v, k) => (headers[k] = v));
    const r = await this.handle({
      method: init.method ?? 'GET',
      url: input,
      headers,
      body: typeof init.body === 'string' ? init.body : null,
    });
    return new Response(r.status === 204 ? null : r.body, { status: r.status, headers: r.headers });
  };
}
