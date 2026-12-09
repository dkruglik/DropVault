import { describe, expect, it, vi } from 'vitest';
import { FakeClock } from '../../../shared/clock/index.js';
import { ListOffersService, metadataCacheKey } from '../application/list-offers.service.js';
import type { OfferMetadata, OfferMetadataRepository, OfferStockReader } from '../application/ports.js';
import { TtlLruCache } from '../infrastructure/ttl-lru-cache.js';

const T0 = new Date('2026-12-09T12:00:00Z');
const meta = (id: string): OfferMetadata => ({
  id, game: { id: 1, slug: 'g', name: 'G' }, title: id, category: 'skin', priceMinor: 100, currency: 'USD',
  stockType: 'pooled', totalUnits: 5, perPlayerLimit: 1, opensAt: T0, endsAt: new Date(T0.getTime() + 3_600_000), paused: false,
});

function setup(rows: OfferMetadata[], stock: Map<string, number>) {
  const cache = new TtlLruCache<readonly OfferMetadata[]>(new FakeClock(T0), 30_000, 200);
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const findMatching = vi.fn(async () => { await gate; return rows; });
  const repo: OfferMetadataRepository = { findMatching, findById: () => Promise.resolve(null) };
  const reader: OfferStockReader = { availableByOfferIds: () => Promise.resolve(stock) };
  const clock = new FakeClock(T0);
  const warn = vi.fn();
  const service = new ListOffersService(repo, reader, cache, clock, { warn });
  return { service, findMatching, release, warn, cache };
}
const input = { page: 1, pageSize: 20, sort: 'opens_at_asc' } as const;

describe('ListOffersService', () => {
  it('a load that started before an invalidation does not store its rows, and later callers do not join it', async () => {
    const { service, findMatching, release, cache } = setup([meta('a')], new Map([['a', 5]]));
    const stale = service.list(input);
    cache.clear();
    const fresh = service.list(input);
    release();
    await Promise.all([stale, fresh]);
    expect(findMatching).toHaveBeenCalledTimes(2);
    await service.list(input);
    expect(findMatching).toHaveBeenCalledTimes(2);
    const before = cache.version;
    cache.clear();
    expect(cache.version).toBe(before + 1);
  });

  it('runs one metadata query for concurrent misses on the same key', async () => {
    const { service, findMatching, release } = setup([meta('a')], new Map([['a', 5]]));
    const calls = [service.list(input), service.list(input), service.list({ ...input, state: 'live' })];
    release();
    const results = await Promise.all(calls);
    expect(findMatching).toHaveBeenCalledTimes(1);
    expect(results.map((r) => r.total)).toEqual([1, 1, 1]);
  });

  it('drops the in-flight entry after a failure so the next call retries', async () => {
    const { service, findMatching, release } = setup([meta('a')], new Map([['a', 5]]));
    findMatching.mockRejectedValueOnce(new Error('db down'));
    await expect(service.list(input)).rejects.toThrow('db down');
    release();
    await expect(service.list(input)).resolves.toMatchObject({ total: 1 });
    expect(findMatching).toHaveBeenCalledTimes(2);
  });

  it('warns with the offer id when a stock row is missing and shows remaining 0', async () => {
    const { service, release, warn } = setup([meta('a')], new Map());
    release();
    const { items } = await service.list(input);
    expect(items[0]).toMatchObject({ remaining: 0, state: 'sold_out' });
    expect(warn).toHaveBeenCalledWith({ offerId: 'a' }, 'offer has no stock row');
  });
});

describe('metadataCacheKey', () => {
  const base = { sort: 'opens_at_asc' } as const;
  it('treats a blank gameIds list like an absent one', () => {
    expect(metadataCacheKey({ ...base, gameIds: [] })).toBe(metadataCacheKey(base));
  });
  it('keeps q as given so the database decides matching', () => {
    expect(metadataCacheKey({ ...base, q: 'Dragon' })).not.toBe(metadataCacheKey({ ...base, q: 'dragon' }));
  });
});
