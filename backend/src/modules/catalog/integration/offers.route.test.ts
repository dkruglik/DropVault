import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { ApiErrorSchema, OfferResponseSchema, OffersResponseSchema } from '@dropvault/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import { createFixture, createOfferWithStock, setStockCounts, T0, type Fixture } from '../../../../tests/helpers/fixtures.js';
import { buildTestApp } from '../../../../tests/helpers/test-app.js';
import { FakeClock } from '../../../shared/clock/index.js';
import { createPrismaClient } from '../../../shared/db/prisma-client.js';

const prisma = createPrismaClient();
let fx: Fixture;
let app: FastifyInstance;
let firstId: string;
let pausedId: string;

beforeAll(async () => {
  fx = await createFixture(prisma, 'offroute');
  const total = 5;
  firstId = await createOfferWithStock(prisma, fx, { title: `${fx.prefix} a`, totalUnits: 10, stockType: 'numbered' }, { reserved: 2, sold: 3 });
  for (let i = 1; i < total; i += 1) {
    await createOfferWithStock(prisma, fx, { title: `${fx.prefix} ${String.fromCharCode(97 + i)}`, priceMinor: BigInt(100 * (i + 1)) });
  }
  pausedId = await createOfferWithStock(prisma, fx, { title: `${fx.prefix} paused`, pausedAt: T0 });
  app = buildTestApp(prisma, { clock: new FakeClock(T0) });
  await app.ready();
}, 60_000);
afterAll(async () => {
  await app.close();
  await cleanupFixture(prisma, fx);
  await prisma.$disconnect();
});

const list = (query: Record<string, string>): Promise<LightMyRequestResponse> =>
  app.inject({ url: '/api/offers', query: { gameIds: String(fx.gameId), ...query } });

describe('GET /api/offers', () => {
  it('returns every REQ-2 field, remaining stock, the server time, and no-store', async () => {
    const res = await list({ q: `${fx.prefix} a` });
    expect(res.headers['cache-control']).toBe('no-store');
    const body = OffersResponseSchema.parse(res.json());
    expect(body.serverNow).toBe(T0.toISOString());
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toEqual({
      id: firstId,
      game: { id: fx.gameId, slug: fx.prefix, name: fx.prefix },
      title: `${fx.prefix} a`,
      category: 'skin',
      priceMinor: 500,
      currency: 'USD',
      stockType: 'numbered',
      totalUnits: 10,
      perPlayerLimit: 2,
      opensAt: T0.toISOString(),
      endsAt: new Date(T0.getTime() + 3_600_000).toISOString(),
      state: 'live',
      paused: false,
      remaining: 5,
    });
  });

  it('flags a paused drop without changing its state', async () => {
    const res = await app.inject({ url: `/api/offers/${pausedId}` });
    expect(OfferResponseSchema.parse(res.json()).offer).toMatchObject({ paused: true, state: 'live' });
  });

});

describe('GET /api/offers paging and validation', () => {
  it('paginates with a stable order and a total over all pages', async () => {
    const page1 = (await list({ sort: 'title_asc', pageSize: '4', page: '1' })).json<{ items: { title: string }[]; total: number }>();
    const page2 = (await list({ sort: 'title_asc', pageSize: '4', page: '2' })).json<{ items: { title: string }[]; total: number }>();
    expect(page1.total).toBe(6);
    expect(page1.items).toHaveLength(4);
    expect(page2.items).toHaveLength(2);
    expect(page2.items[1]?.title).toBe(`${fx.prefix} paused`);
    const beyond = (await list({ pageSize: '4', page: '3' })).json<{ items: unknown[]; total: number }>();
    expect(beyond).toMatchObject({ items: [], total: 6 });
  });

  it('sorts by price descending', async () => {
    const { items } = (await list({ sort: 'price_desc' })).json<{ items: { priceMinor: number }[] }>();
    const prices = items.map((i) => i.priceMinor);
    expect(prices).toEqual([...prices].sort((x, y) => y - x));
  });

  it.each([
    ['priceMin > priceMax', { priceMin: '500', priceMax: '100' }, 'priceMin'],
    ['pageSize over 100', { pageSize: '101' }, 'pageSize'],
    ['unknown sort', { sort: 'stock_desc' }, 'sort'],
    ['search over 100 chars', { q: 'x'.repeat(101) }, 'q'],
    ['search with a NUL byte', { q: 'a\u0000b' }, 'q'],
  ])('rejects %s with 400 VALIDATION_FAILED and no values echoed', async (_n, query, field) => {
    const res = await list(query);
    expect(res.statusCode).toBe(400);
    const { error } = res.json<{ error: { code: string; fields: string[] } }>();
    expect(error.code).toBe('VALIDATION_FAILED');
    expect(error.fields).toContain(field);
    expect(res.body).not.toContain('xxxxxxxx');
  });
});

describe('GET /api/offers rate limit', () => {
  async function statuses(times: number, send: () => Promise<LightMyRequestResponse>): Promise<number[]> {
    const out: number[] = [];
    for (let i = 0; i < times; i += 1) out.push((await send()).statusCode);
    return out;
  }

  it('answers 429 RATE_LIMITED past OFFERS_RATE_LIMIT_PER_MIN per IP (5 here); another IP and the other catalog routes are not affected', async () => {
    const limited = buildTestApp(prisma, { clock: new FakeClock(T0), security: { offersRateLimitPerMin: 5 } });
    const from = (url: string, ip = '203.0.113.7'): Promise<LightMyRequestResponse> => limited.inject({ url, remoteAddress: ip });
    try {
      expect(await statuses(6, () => from('/api/offers'))).toEqual([200, 200, 200, 200, 200, 429]);
      const blocked = await from('/api/offers');
      expect(ApiErrorSchema.parse(blocked.json()).error.code).toBe('RATE_LIMITED');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      expect((await from('/api/offers', '203.0.113.8')).statusCode).toBe(200);
      expect((await from(`/api/offers/${firstId}`)).statusCode).toBe(200);
      expect((await from('/api/games')).statusCode).toBe(200);
    } finally {
      await limited.close();
    }
  });

  it('keys the limit on the forwarded client IP behind the proxy, not on the proxy address', async () => {
    const proxied = buildTestApp(prisma, { clock: new FakeClock(T0), trustProxy: true, security: { offersRateLimitPerMin: 2 } });
    const from = (client: string): Promise<LightMyRequestResponse> =>
      proxied.inject({ url: '/api/offers', remoteAddress: '172.18.0.5', headers: { 'x-forwarded-for': client } });
    try {
      expect(await statuses(3, () => from('198.51.100.1'))).toEqual([200, 200, 429]);
      expect((await from('198.51.100.2')).statusCode).toBe(200);
    } finally {
      await proxied.close();
    }
  });
});

describe('GET /api/offers bracketed gameIds[] and errors', () => {
  it('filters by gameIds[] and 400s on an unknown key, both with no-store', async () => {
    const ok = await app.inject({ url: `/api/offers?gameIds[]=${fx.gameId}&gameIds[]=999999&pageSize=100` });
    expect(ok.json<{ total: number }>().total).toBe(6);
    const typo = await app.inject({ url: `/api/offers?gameId=${fx.gameId}` });
    expect(typo.statusCode).toBe(400);
    expect(typo.headers['cache-control']).toBe('no-store');
  });

  it('exposes the catalog module handle on the app for back-office invalidation', () => {
    expect(() => app.catalog.invalidateCatalogCache()).not.toThrow();
  });
});

describe('GET /api/offers/:id', () => {
  it('returns the offer with fresh stock and no-store', async () => {
    const res = await app.inject({ url: `/api/offers/${firstId}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(OfferResponseSchema.parse(res.json()).offer.remaining).toBe(5);
    await setStockCounts(prisma, firstId, { sold: 10 });
    const after = await app.inject({ url: `/api/offers/${firstId}` });
    expect(after.json<{ offer: { remaining: number; state: string } }>().offer).toMatchObject({ remaining: 0, state: 'sold_out' });
  });

  it('answers 404 NOT_FOUND for an unknown id and 400 for a malformed one', async () => {
    const unknown = await app.inject({ url: '/api/offers/00000000-0000-4000-8000-000000000000' });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.headers['cache-control']).toBe('no-store');
    expect(unknown.json<{ error: { code: string } }>().error.code).toBe('NOT_FOUND');
    expect((await app.inject({ url: '/api/offers/not-a-uuid' })).statusCode).toBe(400);
  });
});

describe('GET /api/games', () => {
  it('lists the games with no-store', async () => {
    const res = await app.inject({ url: '/api/games' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json<{ games: { id: number }[] }>().games.map((g) => g.id)).toContain(fx.gameId);
  });
});
