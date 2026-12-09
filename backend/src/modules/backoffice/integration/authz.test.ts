import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_WEB_ORIGIN } from '../../../../tests/helpers/http-session.js';
import { send } from '../../../../tests/helpers/inventory-http.js';
import { purchasesEnv, type PurchasesEnv } from '../../../../tests/helpers/purchases-env.js';
import { hashSessionToken } from '../../auth/domain/session-token.js';

let env: PurchasesEnv;
beforeAll(async () => { env = await purchasesEnv('authz'); }, 60_000);
afterAll(() => env.close());

const id = randomUUID();
const ROUTES: readonly { method: 'GET' | 'POST'; url: string }[] = [
  { method: 'GET', url: '/api/admin/drops' },
  { method: 'POST', url: '/api/admin/drops' },
  { method: 'GET', url: `/api/admin/drops/${id}/stock` },
  { method: 'POST', url: `/api/admin/drops/${id}/pause` },
  { method: 'POST', url: `/api/admin/drops/${id}/resume` },
  { method: 'GET', url: '/api/admin/orders' },
  { method: 'GET', url: `/api/admin/orders/${id}` },
  { method: 'POST', url: `/api/admin/orders/${id}/refund` },
  { method: 'POST', url: `/api/admin/orders/${id}/refund-retry` },
  { method: 'GET', url: '/api/admin/kpi' },
];

const call = (route: (typeof ROUTES)[number], cookie?: string) =>
  env.app.inject({
    method: route.method, url: route.url,
    headers: cookie === undefined ? {} : { cookie: `dv_session=${cookie}` },
  });

describe('REQ-31 role protection on every /api/admin/* route', () => {
  it.each(ROUTES)('$method $url: 401 without a session, 401 with an unknown token', async (route) => {
    expect((await call(route)).statusCode).toBe(401);
    expect((await call(route, `${env.fx.prefix}-nope`)).statusCode).toBe(401);
  });

  it.each(ROUTES)('$method $url: 401 with an expired session', async (route) => {
    const token = `${env.fx.prefix}-old-${route.method}-${route.url.length}`;
    await env.prisma.session.create({ data: { tokenHash: hashSessionToken(token), playerId: env.adminId, expiresAt: new Date(env.clock.now().getTime() - 1000) } });
    expect((await call(route, token)).statusCode).toBe(401);
  });

  it.each(ROUTES)('$method $url: 403 FORBIDDEN for a player, with or without CSRF', async (route) => {
    const res = route.method === 'GET'
      ? await env.app.inject({ url: route.url, headers: { cookie: env.buyer.jar.header() } })
      : await send(env.app, env.buyer, 'POST', route.url, {});
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: { code: 'FORBIDDEN' } });
    if (route.method === 'POST') {
      const bare = await env.app.inject({ method: 'POST', url: route.url, headers: { cookie: env.buyer.jar.header() } });
      expect(bare.json()).toMatchObject({ error: { code: 'FORBIDDEN' } });
    }
  });

  it.each(ROUTES.filter((r) => r.method === 'POST'))('$method $url: an admin without a CSRF token or from a foreign Origin gets 403', async (route) => {
    const headers = { cookie: env.admin.jar.header() };
    const noToken = await env.app.inject({ method: 'POST', url: route.url, headers: { ...headers, origin: TEST_WEB_ORIGIN }, payload: {} });
    expect(noToken.statusCode).toBe(403);
    expect(noToken.json()).toMatchObject({ error: { code: 'CSRF_INVALID' } });
    const foreign = await env.app.inject({
      method: 'POST', url: route.url, headers: { ...headers, origin: 'http://evil.example', 'x-csrf-token': env.admin.csrf }, payload: {},
    });
    expect(foreign.statusCode).toBe(403);
    expect(foreign.json()).toMatchObject({ error: { code: 'ORIGIN_INVALID' } });
    const noOrigin = await env.app.inject({ method: 'POST', url: route.url, headers: { ...headers, 'x-csrf-token': env.admin.csrf }, payload: {} });
    expect(noOrigin.statusCode).toBe(403);
  });

  it('an admin passes the role check on every route (never 401 or 403 FORBIDDEN)', async () => {
    for (const route of ROUTES) {
      const res = route.method === 'GET'
        ? await env.app.inject({ url: route.url, headers: { cookie: env.admin.jar.header() } })
        : await send(env.app, env.admin, 'POST', route.url, {});
      expect([401, 403]).not.toContain(res.statusCode);
    }
  });
});
