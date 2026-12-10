import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { registerErrorHandling } from '../../../presentation/http/errors/error-mapper.js';
import { FakeClock } from '../../../shared/clock/index.js';
import type { PrismaClient } from '../../../shared/db/prisma-client.js';
import { createCatalogModule } from '../catalog.module.js';

const T0 = new Date('2026-12-09T12:00:00Z');

async function setup(cacheTtlMs: number | undefined) {
  const queryRaw = vi.fn(() => Promise.resolve([]));
  const prisma = { $queryRaw: queryRaw, offerStock: { findMany: () => Promise.resolve([]) } } as unknown as PrismaClient;
  const clock = new FakeClock(T0);
  const app = Fastify({ logger: false });
  registerErrorHandling(app);
  const catalog = createCatalogModule({
    prisma, clock, log: app.log, offersRateLimitPerMin: 300, ...(cacheTtlMs === undefined ? {} : { cacheTtlMs }),
  });
  await app.register(catalog.routes);
  await app.ready();
  const list = (): Promise<unknown> => app.inject({ url: '/api/offers' });
  return { app, clock, queryRaw, list };
}

describe('createCatalogModule cacheTtlMs (CATALOG_CACHE_TTL_MS)', () => {
  it('honours a configured TTL: cached before it, reloaded at it', async () => {
    const { app, clock, queryRaw, list } = await setup(5_000);
    await list();
    clock.advance(4_999);
    await list();
    expect(queryRaw).toHaveBeenCalledTimes(1);
    clock.advance(1);
    await list();
    expect(queryRaw).toHaveBeenCalledTimes(2);
    await app.close();
  });

  it('defaults to 30 s when no TTL is given', async () => {
    const { app, clock, queryRaw, list } = await setup(undefined);
    await list();
    clock.advance(29_999);
    await list();
    expect(queryRaw).toHaveBeenCalledTimes(1);
    clock.advance(1);
    await list();
    expect(queryRaw).toHaveBeenCalledTimes(2);
    await app.close();
  });
});
