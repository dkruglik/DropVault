import { describe, expect, it, vi } from 'vitest';
import { ApiClient, ApiError } from './api-client';

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const csrf = (token: string): Response => json({ csrfToken: token });
const csrfError = (): Response => json({ error: { code: 'CSRF_INVALID', message: 'Invalid CSRF token' } }, 403);
const echo = { parse: (v: unknown): unknown => v };

function clientWith(handler: Handler) {
  const fetchFn = vi.fn((input: RequestInfo | URL, init?: RequestInit) => Promise.resolve(handler(String(input), init ?? {})));
  return { client: new ApiClient({ fetchFn: fetchFn as unknown as typeof fetch }), fetchFn };
}

const headerOf = (init: RequestInit | undefined, name: string): string | undefined =>
  (init?.headers as Record<string, string> | undefined)?.[name];

describe('ApiClient', () => {
  it('sends credentials on reads and no CSRF header', async () => {
    const { client, fetchFn } = clientWith(() => json({ ok: true }));
    await client.get('/api/offers', echo);
    const init = fetchFn.mock.calls[0]?.[1];
    expect(init?.credentials).toBe('include');
    expect(headerOf(init, 'X-CSRF-Token')).toBeUndefined();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('fetches the CSRF token once and sends it on every mutation', async () => {
    const { client, fetchFn } = clientWith((url) => (url === '/api/auth/csrf' ? csrf('tok-1') : json({ ok: true })));
    await client.post('/api/reservations', { a: 1 }, echo);
    await client.delete('/api/reservations/1').catch(() => undefined);
    const calls = fetchFn.mock.calls.map(([url]) => String(url));
    expect(calls.filter((u) => u === '/api/auth/csrf')).toHaveLength(1);
    const mutations = fetchFn.mock.calls.filter(([url]) => url !== '/api/auth/csrf');
    expect(mutations.map(([, init]) => headerOf(init, 'X-CSRF-Token'))).toEqual(['tok-1', 'tok-1']);
    expect(mutations[0]?.[1]?.credentials).toBe('include');
  });

  it('refetches the token after a 403 CSRF_INVALID and retries once', async () => {
    let issued = 0;
    const { client, fetchFn } = clientWith((url, init) => {
      if (url === '/api/auth/csrf') return csrf(`tok-${++issued}`);
      return headerOf(init, 'X-CSRF-Token') === 'tok-2' ? json({ ok: true }) : csrfError();
    });
    await expect(client.post('/api/auth/login', { handle: 'a' }, echo)).resolves.toEqual({ ok: true });
    expect(fetchFn.mock.calls.filter(([u]) => u === '/api/auth/csrf')).toHaveLength(2);
  });

  it('does not retry a second CSRF_INVALID', async () => {
    const { client, fetchFn } = clientWith((url) => (url === '/api/auth/csrf' ? csrf('t') : csrfError()));
    await expect(client.post('/api/x', {}, echo)).rejects.toMatchObject({ status: 403, code: 'CSRF_INVALID' });
    expect(fetchFn.mock.calls.filter(([u]) => u !== '/api/auth/csrf')).toHaveLength(2);
  });
});

describe('ApiClient error mapping', () => {
  it('turns a 500 body with errorId into an ApiError carrying it', async () => {
    const body = { error: { code: 'INTERNAL', message: 'Something went wrong', errorId: 'abcdef0123456789' } };
    const { client } = clientWith(() => json(body, 500));
    const error = await client.get('/api/offers', echo).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 500, code: 'INTERNAL', errorId: 'abcdef0123456789' });
  });

  it('turns a body that fails ApiErrorSchema into ApiError INTERNAL', async () => {
    const { client } = clientWith(() => json({ unexpected: true }, 502));
    await expect(client.get('/api/offers', echo)).rejects.toMatchObject({ status: 502, code: 'INTERNAL' });
  });

  it('turns a non-JSON error body into ApiError INTERNAL', async () => {
    const { client } = clientWith(() => new Response('<html>', { status: 503 }));
    await expect(client.get('/api/offers', echo)).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  it('maps a network failure to ApiError NETWORK', async () => {
    const client = new ApiClient({ fetchFn: (() => Promise.reject(new TypeError('down'))) as unknown as typeof fetch });
    await expect(client.get('/api/offers', echo)).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
  });

  it('treats 204 as success for void endpoints', async () => {
    const { client } = clientWith((url) => (url === '/api/auth/csrf' ? csrf('t') : new Response(null, { status: 204 })));
    await expect(client.delete('/api/reservations/1')).resolves.toBeUndefined();
  });
});

describe('ApiClient robustness', () => {
  it('sends one CSRF request for parallel mutations', async () => {
    const { client, fetchFn } = clientWith((url) => (url === '/api/auth/csrf' ? csrf('t') : json({ ok: true })));
    await Promise.all([client.post('/api/a', {}, echo), client.post('/api/b', {}, echo), client.delete('/api/c')]);
    expect(fetchFn.mock.calls.filter(([u]) => u === '/api/auth/csrf')).toHaveLength(1);
  });

  it('maps a malformed 200 body to ApiError INTERNAL keeping the status', async () => {
    const { client } = clientWith(() => new Response('<html>', { status: 200 }));
    await expect(client.get('/api/offers', echo)).rejects.toMatchObject({ status: 200, code: 'INTERNAL' });
  });

  it('maps a response that fails the schema to ApiError INTERNAL', async () => {
    const { client } = clientWith(() => json({ nope: 1 }));
    const strict = {
      parse: (v: unknown): never => {
        throw new Error(String(v));
      },
    };
    await expect(client.get('/api/offers', strict)).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  it('does not retry a GET that answers 403 CSRF_INVALID', async () => {
    const { client, fetchFn } = clientWith(() => csrfError());
    await expect(client.get('/api/offers', echo)).rejects.toMatchObject({ code: 'CSRF_INVALID' });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('reports a 401 from any call except /me and login through onUnauthorized', async () => {
    const onUnauthorized = vi.fn();
    const unauth = (): Response => json({ error: { code: 'UNAUTHENTICATED', message: 'x' } }, 401);
    const fetchFn = vi.fn(() => Promise.resolve(unauth())) as unknown as typeof fetch;
    const client = new ApiClient({ fetchFn, onUnauthorized });
    await client.get('/api/auth/me', echo).catch(() => undefined);
    await client.get('/api/auth/login', echo).catch(() => undefined);
    expect(onUnauthorized).not.toHaveBeenCalled();
    await client.get('/api/me/purchases', echo).catch(() => undefined);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
