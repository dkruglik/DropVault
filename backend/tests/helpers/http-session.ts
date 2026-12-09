import type { FastifyInstance } from 'fastify';

type LightMyRequestResponse = Awaited<ReturnType<FastifyInstance['inject']>>;

export const TEST_WEB_ORIGIN = 'http://localhost:5173';
/** A fixed test-only value, not a real secret (≥ 32 bytes like the generated one). */
export const TEST_COOKIE_SECRET = 'test-only-cookie-secret-0123456789abcdef';

/** A browser-like cookie jar: keeps raw Set-Cookie values and drops cleared cookies. */
export class CookieJar {
  private readonly cookies = new Map<string, string>();

  absorb(res: LightMyRequestResponse): void {
    const raw = res.headers['set-cookie'];
    const lines = raw === undefined ? [] : Array.isArray(raw) ? raw : [raw];
    for (const line of lines) {
      const [pair = '', ...attrs] = line.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const cleared = value === '' || attrs.some((a) => /^\s*max-age=0$/i.test(a));
      if (cleared) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  get(name: string): string | undefined {
    return this.cookies.get(name);
  }

  set(name: string, value: string): void {
    this.cookies.set(name, value);
  }

  header(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }
}

export async function fetchCsrf(app: FastifyInstance, jar: CookieJar): Promise<string> {
  const res = await app.inject({ method: 'GET', url: '/api/auth/csrf', headers: { cookie: jar.header() } });
  jar.absorb(res);
  return (res.json() as { csrfToken: string }).csrfToken;
}

export interface PostOptions {
  readonly token?: string | undefined;
  readonly origin?: string | undefined;
}

export async function postJson(
  app: FastifyInstance, jar: CookieJar, url: string, body: unknown, options: PostOptions = {},
): Promise<LightMyRequestResponse> {
  const headers: Record<string, string> = { cookie: jar.header(), origin: options.origin ?? TEST_WEB_ORIGIN };
  if (options.token !== undefined) headers['x-csrf-token'] = options.token;
  const res = await app.inject({ method: 'POST', url, headers, payload: body as object });
  jar.absorb(res);
  return res;
}

export async function loginAs(
  app: FastifyInstance, jar: CookieJar, handle: string, password: string,
): Promise<LightMyRequestResponse> {
  const token = await fetchCsrf(app, jar);
  return postJson(app, jar, '/api/auth/login', { handle, password }, { token });
}
