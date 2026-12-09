import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import { createFixture, createOfferWithStock, setStockCounts, T0, type Fixture } from '../../../../tests/helpers/fixtures.js';
import { buildTestApp } from '../../../../tests/helpers/test-app.js';
import { FakeClock } from '../../../shared/clock/index.js';
import { createPrismaClient } from '../../../shared/db/prisma-client.js';

const prisma = createPrismaClient();
const HOUR = 3_600_000;
const at = (ms: number): Date => new Date(T0.getTime() + ms);
const iso = (ms: number): string => at(ms).toISOString();
let a: Fixture;
let b: Fixture;
let app: FastifyInstance;
const id: Record<string, string> = {};

beforeAll(async () => {
  a = await createFixture(prisma, 'fltA');
  b = await createFixture(prisma, 'fltB');
  const title = (fx: Fixture, s: string): string => `${fx.prefix} ${s}`;
  id['a1'] = await createOfferWithStock(prisma, a, { title: title(a, 'dragon skin'), priceMinor: 300n });
  id['a2'] = await createOfferWithStock(prisma, a, {
    title: title(a, 'dragon pack'), category: 'currency_pack', priceMinor: 300n, opensAt: at(-HOUR), endsAt: at(HOUR),
  });
  id['a3'] = await createOfferWithStock(prisma, a, { title: title(a, 'unicorn skin'), priceMinor: 900n });
  id['a4'] = await createOfferWithStock(prisma, a, {
    title: title(a, 'dragon skin late'), priceMinor: 300n, opensAt: at(2 * HOUR), endsAt: at(3 * HOUR),
  });
  id['b1'] = await createOfferWithStock(prisma, b, { title: title(b, 'dragon skin'), priceMinor: 300n });
  await setStockCounts(prisma, id['a3']!, { sold: 10 });
  app = buildTestApp(prisma, { clock: new FakeClock(T0) });
  await app.ready();
}, 60_000);
afterAll(async () => {
  await app.close();
  await cleanupFixture(prisma, a);
  await cleanupFixture(prisma, b);
  await prisma.$disconnect();
});

/** Titles (without the per-file prefix) returned for a query, sorted for stable comparison. */
async function names(query: Record<string, string>): Promise<string[]> {
  const res = await app.inject({ url: '/api/offers', query: { pageSize: '100', ...query } });
  expect(res.statusCode).toBe(200);
  const { items } = res.json<{ items: { title: string }[] }>();
  return items.map((i) => i.title.replace(/^t-\w+-[0-9a-f]+ /, (m) => (m.includes(b.prefix) ? 'B:' : ''))).sort();
}

describe('GET /api/offers filters', () => {
  it('gameIds alone: one game, then several (repeated key and comma list)', async () => {
    expect(await names({ gameIds: String(b.gameId) })).toEqual(['B:dragon skin']);
    expect(await names({ gameIds: `${a.gameId},${b.gameId}` })).toHaveLength(5);
    const res = await app.inject({ url: `/api/offers?gameIds=${a.gameId}&gameIds=${b.gameId}&pageSize=100` });
    expect(res.json<{ total: number }>().total).toBe(5);
  });

  it('q alone matches the title case-insensitively and treats % and _ literally', async () => {
    expect(await names({ q: a.prefix.toUpperCase() })).toHaveLength(4);
    expect(await names({ q: `${a.prefix} DRAGON` })).toEqual(['dragon pack', 'dragon skin', 'dragon skin late']);
    expect(await names({ q: '%' })).toEqual([]);
  });

  it('category alone', async () => {
    expect(await names({ gameIds: String(a.gameId), category: 'currency_pack' })).toEqual(['dragon pack']);
    expect(await names({ gameIds: String(a.gameId), category: 'skin' })).toHaveLength(3);
  });

  it('price range alone is inclusive on both ends', async () => {
    const g = String(a.gameId);
    expect(await names({ gameIds: g, priceMin: '300', priceMax: '300' })).toHaveLength(3);
    expect(await names({ gameIds: g, priceMin: '301' })).toEqual(['unicorn skin']);
    expect(await names({ gameIds: g, priceMax: '299' })).toEqual([]);
  });

  it('state alone is derived from the clock and the stock', async () => {
    const g = String(a.gameId);
    expect(await names({ gameIds: g, state: 'live' })).toEqual(['dragon pack', 'dragon skin']);
    expect(await names({ gameIds: g, state: 'sold_out' })).toEqual(['unicorn skin']);
    expect(await names({ gameIds: g, state: 'upcoming' })).toEqual(['dragon skin late']);
    expect(await names({ gameIds: g, state: 'ended' })).toEqual([]);
  });

  it('opening range includes opensFrom and excludes opensTo', async () => {
    const g = String(a.gameId);
    expect(await names({ gameIds: g, opensFrom: iso(0) })).toEqual(['dragon skin', 'dragon skin late', 'unicorn skin']);
    expect(await names({ gameIds: g, opensTo: iso(0) })).toEqual(['dragon pack']);
    expect(await names({ gameIds: g, opensFrom: iso(0), opensTo: iso(2 * HOUR) })).toEqual(['dragon skin', 'unicorn skin']);
  });

  it('all criteria combined return exactly the offers matching every one', async () => {
    const found = await names({
      gameIds: `${a.gameId},${b.gameId}`, category: 'skin', priceMin: '100', priceMax: '500', state: 'live',
      opensFrom: iso(0), opensTo: iso(HOUR), q: 'dragon',
    });
    expect(found).toEqual(['B:dragon skin', 'dragon skin']);
  });

  it('an empty result is an empty page with total 0', async () => {
    const res = await app.inject({ url: '/api/offers', query: { gameIds: String(a.gameId), q: 'no-such-title-xyz' } });
    expect(res.json()).toMatchObject({ items: [], total: 0, page: 1 });
  });
});
