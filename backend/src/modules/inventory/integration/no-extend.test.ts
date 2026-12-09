import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import { createFixture, createOfferWithStock, type Fixture } from '../../../../tests/helpers/fixtures.js';
import { HOLD_MINUTES, inventoryFor, T_OPEN } from '../../../../tests/helpers/inventory.js';
import { buildTestApp } from '../../../../tests/helpers/test-app.js';
import { FakeClock } from '../../../shared/clock/index.js';
import { createPrismaClient } from '../../../shared/db/prisma-client.js';

const prisma = createPrismaClient();
const clock = new FakeClock(T_OPEN);
let fx: Fixture;
let app: FastifyInstance;

beforeAll(async () => {
  fx = await createFixture(prisma, 'noextend');
  app = buildTestApp(prisma, { clock });
  await app.ready();
}, 60_000);
afterAll(async () => {
  await app.close();
  await cleanupFixture(prisma, fx);
  await prisma.$disconnect();
});

describe('no extension of a hold (REQ-12, Brief §2.3)', () => {
  it('registers no route that accepts expires_at or renews a reservation', () => {
    const routes = app.printRoutes({ commonPrefix: false });
    const reservationRoutes = routes.split('\n').filter((l) => /reservations/.test(l)).join('\n');
    expect(reservationRoutes).not.toMatch(/extend|renew|refresh|expire|ttl/i);
    const methods = ['PUT', 'PATCH'];
    for (const method of methods) expect(app.hasRoute({ method, url: '/api/reservations/:id' } as never)).toBe(false);
  });

  it('keeps the first hold unchanged when the same player reserves again later', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 10, perPlayerLimit: 5 });
    const inventory = inventoryFor(prisma, clock);
    const first = await inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 1 });
    clock.advance(3 * 60_000);
    const second = await inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 1 });
    clock.set(T_OPEN);
    const row = await prisma.reservation.findUniqueOrThrow({ where: { id: first.reservationId } });
    expect(row.expiresAt).toEqual(first.expiresAt);
    expect(first.expiresAt.getTime()).toBe(T_OPEN.getTime() + HOLD_MINUTES * 60_000);
    expect(second.expiresAt.getTime() - first.expiresAt.getTime()).toBe(3 * 60_000);
  });
});
