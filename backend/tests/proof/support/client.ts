import { config } from './env.js';

export interface ApiResult {
  readonly status: number;
  readonly body: unknown;
}

/** The `error.code` of a provider-style API error body, or undefined. */
export function errorCode(result: ApiResult): string | undefined {
  const body = result.body as { error?: { code?: string } } | null;
  return body?.error?.code;
}

/** A black-box browser stand-in: cookie jar, CSRF token, Origin = WEB_ORIGIN (D25, rule 42). */
export class PlayerClient {
  private readonly cookies = new Map<string, string>();
  private csrf = '';

  constructor(readonly handle: string) {}

  private absorb(res: Response): void {
    for (const line of res.headers.getSetCookie()) {
      const [pair = ''] = line.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (value === '' || /max-age=0/i.test(line)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  private async send(method: string, path: string, body?: unknown): Promise<ApiResult> {
    const headers: Record<string, string> = {
      cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
      origin: config.webOrigin,
    };
    if (method !== 'GET') {
      headers['x-csrf-token'] = this.csrf;
      headers['content-type'] = 'application/json';
    }
    const res = await fetch(`${config.proofBackendUrl}${path}`, {
      method, headers, ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    });
    this.absorb(res);
    const text = await res.text();
    return { status: res.status, body: text === '' ? null : (JSON.parse(text) as unknown) };
  }

  private async refreshCsrf(): Promise<void> {
    const res = await this.send('GET', '/api/auth/csrf');
    this.csrf = (res.body as { csrfToken: string }).csrfToken;
  }

  async login(password: string): Promise<void> {
    await this.refreshCsrf();
    const res = await this.send('POST', '/api/auth/login', { handle: this.handle, password });
    if (res.status !== 200) throw new Error(`login of ${this.handle} answered ${res.status}`);
    await this.refreshCsrf();
  }

  /** Ends the session (best effort: a failed logout must not hide a test result). */
  async logout(): Promise<void> {
    await this.send('POST', '/api/auth/logout').catch(() => undefined);
  }

  get(path: string): Promise<ApiResult> {
    return this.send('GET', path);
  }

  post(path: string, body?: unknown): Promise<ApiResult> {
    return this.send('POST', path, body);
  }

  del(path: string): Promise<ApiResult> {
    return this.send('DELETE', path);
  }
}

export async function loginPlayers(handles: readonly string[]): Promise<PlayerClient[]> {
  const players = handles.map((h) => new PlayerClient(h));
  await Promise.all(players.map((p) => p.login(config.demoPassword)));
  return players;
}

export const PLAYER_HANDLES = Array.from({ length: 10 }, (_, i) => `player${i + 1}`);
