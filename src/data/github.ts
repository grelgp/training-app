// Minimal GitHub REST client for the training-data repo. The token is only ever put in the
// Authorization header: never in a URL, a message or a log.

export type GHErrorKind = 'network' | 'auth' | 'forbidden' | 'notfound' | 'conflict' | 'ratelimit' | 'server' | 'other';

export class GitHubError extends Error {
  constructor(
    readonly kind: GHErrorKind,
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'GitHubError';
  }
}

export interface RepoRef {
  owner: string;
  repo: string;
  token: string;
}

export interface TreeEntry {
  path: string;
  sha: string;
}

export type FetchFn = (input: string, init: RequestInit) => Promise<Response>;

/** A GitHub Actions run, as far as the app cares. */
export interface WorkflowRun {
  id: number;
  /** queued, in_progress, completed… */
  status: string;
  /** success, failure… once completed. */
  conclusion: string | null;
  /** The run's page on github.com. */
  url: string;
}

export const API = 'https://api.github.com';

const encPath = (p: string): string => p.split('/').map(encodeURIComponent).join('/');

/** UTF-8 text as base64, for the contents API. */
export function b64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function toError(res: Response): Promise<GitHubError> {
  let msg = '';
  try {
    const j: unknown = await res.json();
    if (j && typeof j === 'object' && typeof (j as { message?: unknown }).message === 'string')
      msg = (j as { message: string }).message;
  } catch {
    /* no JSON body */
  }
  const s = res.status;
  if (s === 401) return new GitHubError('auth', s, msg || 'Bad credentials');
  if (s === 429 || (s === 403 && (res.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(msg))))
    return new GitHubError('ratelimit', s, msg || 'Rate limit exceeded');
  if (s === 403) return new GitHubError('forbidden', s, msg || 'Forbidden');
  if (s === 404) return new GitHubError('notfound', s, msg || 'Not Found');
  if (s === 409 || s === 422) return new GitHubError('conflict', s, msg || 'Conflict');
  if (s >= 500) return new GitHubError('server', s, msg || 'Server error');
  return new GitHubError('other', s, msg || 'HTTP ' + s);
}

export class GitHub {
  constructor(
    private readonly ref: RepoRef,
    private readonly fetchFn: FetchFn = (input, init) => fetch(input, init),
    private readonly api: string = API,
  ) {}

  private async call(method: string, path: string, opts: { body?: unknown; raw?: boolean } = {}): Promise<Response> {
    const headers: Record<string, string> = {
      Accept: opts.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      Authorization: 'Bearer ' + this.ref.token,
      'X-GitHub-Api-Version': '2022-11-28',
    };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const url = `${this.api}/repos/${encodeURIComponent(this.ref.owner)}/${encodeURIComponent(this.ref.repo)}${path}`;
    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method,
        headers,
        cache: 'no-store',
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
    } catch {
      throw new GitHubError('network', 0, 'No connection to GitHub');
    }
    if (res.ok) return res;
    throw await toError(res);
  }

  async repoInfo(): Promise<{ fullName: string; private: boolean; defaultBranch: string }> {
    const j = (await (await this.call('GET', '')).json()) as { full_name?: string; private?: boolean; default_branch?: string };
    return { fullName: String(j.full_name ?? ''), private: j.private === true, defaultBranch: String(j.default_branch || 'main') };
  }

  /** The newest run of a workflow started by hand (or by the app), or null if there is none. */
  async lastDispatchRun(workflow: string): Promise<WorkflowRun | null> {
    const j = (await (
      await this.call('GET', `/actions/workflows/${encodeURIComponent(workflow)}/runs?event=workflow_dispatch&per_page=1`)
    ).json()) as { workflow_runs?: { id?: unknown; status?: unknown; conclusion?: unknown; html_url?: unknown }[] };
    const r = j.workflow_runs?.[0];
    if (!r || typeof r.id !== 'number') return null;
    return {
      id: r.id,
      status: String(r.status ?? ''),
      conclusion: typeof r.conclusion === 'string' ? r.conclusion : null,
      url: typeof r.html_url === 'string' && r.html_url.startsWith('https://github.com/') ? r.html_url : '',
    };
  }

  /** Start a workflow that has a workflow_dispatch trigger. Needs Actions: Read and write. */
  async dispatch(workflow: string, ref: string): Promise<void> {
    await this.call('POST', `/actions/workflows/${encodeURIComponent(workflow)}/dispatches`, { body: { ref } });
  }

  /** Every file in the repo with its blob sha. An empty repository has no tree (409). */
  async tree(): Promise<{ entries: TreeEntry[]; truncated: boolean }> {
    let j: { tree?: unknown; truncated?: boolean };
    try {
      j = (await (await this.call('GET', '/git/trees/HEAD?recursive=1')).json()) as typeof j;
    } catch (e) {
      if (e instanceof GitHubError && e.status === 409) return { entries: [], truncated: false };
      throw e;
    }
    const entries: TreeEntry[] = [];
    if (Array.isArray(j.tree))
      for (const e of j.tree as { type?: unknown; path?: unknown; sha?: unknown }[])
        if (e && e.type === 'blob' && typeof e.path === 'string' && typeof e.sha === 'string')
          entries.push({ path: e.path, sha: e.sha });
    return { entries, truncated: j.truncated === true };
  }

  async blobText(sha: string): Promise<string> {
    return (await this.call('GET', '/git/blobs/' + encodeURIComponent(sha), { raw: true })).text();
  }

  /** Current blob sha of a file, or null if it doesn't exist. */
  async fileSha(path: string): Promise<string | null> {
    try {
      const j = (await (await this.call('GET', '/contents/' + encPath(path))).json()) as { sha?: unknown };
      return typeof j.sha === 'string' ? j.sha : null;
    } catch (e) {
      if (e instanceof GitHubError && e.kind === 'notfound') return null;
      throw e;
    }
  }

  /** Create or update a file. Returns the new blob sha. */
  async putFile(path: string, text: string, message: string, sha?: string): Promise<string> {
    const body: Record<string, string> = { message, content: b64(text) };
    if (sha) body.sha = sha;
    const j = (await (await this.call('PUT', '/contents/' + encPath(path), { body })).json()) as {
      content?: { sha?: unknown };
    };
    return typeof j.content?.sha === 'string' ? j.content.sha : '';
  }

  async deleteFile(path: string, message: string, sha: string): Promise<void> {
    await this.call('DELETE', '/contents/' + encPath(path), { body: { message, sha } });
  }
}
