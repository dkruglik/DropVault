import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildCatalogApp } from '../../../../tests/helpers/catalog-app.js';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import { createFixture, createOfferWithStock, setStockCounts, T0, type Fixture } from '../../../../tests/helpers/fixtures.js';
import { FakeClock } from '../../../shared/clock/index.js';
import { createPrismaClient } from '../../../shared/db/prisma-client.js';
import type { CatalogModule } from '../index.js';

const prisma = createPrismaClient();
const HOUR = 3_600_000;
let fx: Fixture;
let clock: FakeClock;
let app: FastifyInstance;
let catalog: CatalogModule;
let metadataQueries: ReturnType<typeof vi.spyOn>;
const ids: string[] = [];

interface Page { items: { id: string; remaining: number; state: string }[]; total: number }

beforeAll(async () => {
  fx = await createFixture(prisma, 'cache');
}, 60_000);
afterAll(async () => {
  await cleanupFixture(prisma, fx);
  await prisma.$disconnect();
});
beforeEach(async () => {
  clock = new FakeClock(T0);
  for (let i = 0; i < 3; i += 1) ids.push(await createOfferWithStock(prisma, fx, { title: `${fx.prefix} o${i}`, totalUnits: 10 }));
  ({ app, catalog } = await buildCatalogApp(prisma, clock));
  metadataQueries = vi.spyOn(prisma, '$queryRaw');
});
afterEach(async () => {
  metadataQueries.mockRestore();
  await app.close();
  await prisma.offerStock.deleteMany({ where: { offerId: { in: ids } } });
  await prisma.offer.deleteMany({ where: { id: { in: ids } } });
  ids.length = 0;
});

const get = async (query: Record<string, string> = {}): Promise<Page> =>
  (await app.inject({ url: '/api/offers', query: { gameIds: String(fx.gameId), sort: 'title_asc', ...query } })).json<Page>();

describe('catalog metadata cache (REQ-7, D7)', () => {
  it('a cache hit still shows fresh stock, with one metadata query', async () => {
    expect((await get()).items.map((i) => i.remaining)).toEqual([10, 10, 10]);
    await setStockCounts(prisma, ids[0]!, { reserved: 4 });
    expect((await get()).items.map((i) => i.remaining)).toEqual([6, 10, 10]);
    expect(metadataQueries).toHaveBeenCalledTimes(1);
  });

  it('a sell-out shifts the state=live total and page 2 at once, from the cached list', async () => {
    const before = await get({ state: 'live', pageSize: '2', page: '2' });
    expect(before).toMatchObject({ total: 3 });
    expect(before.items).toHaveLength(1);
    await setStockCounts(prisma, ids[1]!, { sold: 10 });
    const live = await get({ state: 'live', pageSize: '2', page: '2' });
    expect(live.total).toBe(2);
    expect(live.items).toHaveLength(0);
    const soldOut = await get({ state: 'sold_out' });
    expect(soldOut.items.map((i) => i.id)).toEqual([ids[1]]);
    expect(metadataQueries).toHaveBeenCalledTimes(1);
  });

  it('an opening time passing moves the offer from upcoming to live with no cache clear', async () => {
    await prisma.offer.update({ where: { id: ids[2]! }, data: { opensAt: new Date(T0.getTime() + 10_000) } });
    expect((await get({ state: 'upcoming' })).items.map((i) => i.id)).toEqual([ids[2]]);
    clock.advance(10_000);
    expect((await get({ state: 'upcoming' })).items).toHaveLength(0);
    expect((await get({ state: 'live' })).total).toBe(3);
    expect(metadataQueries).toHaveBeenCalledTimes(1);
  });

  it('serves metadata from the cache until invalidateCatalogCache() is called', async () => {
    expect((await get()).total).toBe(3);
    ids.push(await createOfferWithStock(prisma, fx, { title: `${fx.prefix} o9` }));
    expect((await get()).total).toBe(3);
    catalog.invalidateCatalogCache();
    expect((await get()).total).toBe(4);
    expect(metadataQueries).toHaveBeenCalledTimes(2);
  });

});

describe('catalog metadata cache expiry and keys', () => {
  it('expires cached metadata after the 30 s TTL', async () => {
    await get();
    clock.advance(30_000 - 1);
    await get();
    expect(metadataQueries).toHaveBeenCalledTimes(1);
    clock.advance(1);
    await get();
    expect(metadataQueries).toHaveBeenCalledTimes(2);
  });

  it('keys the cache by the normalised filter: gameIds order does not matter', async () => {
    await get({ gameIds: `${fx.gameId},999999`, q: fx.prefix });
    await get({ gameIds: `999999,${fx.gameId}`, q: fx.prefix });
    expect(metadataQueries).toHaveBeenCalledTimes(1);
    await get({ category: 'skin' });
    expect(metadataQueries).toHaveBeenCalledTimes(2);
  });

  it('reflects an ended drop at once: ends_at passing flips state without a clear', async () => {
    await get();
    clock.advance(HOUR);
    expect((await get({ state: 'ended' })).total).toBe(3);
  });
});
