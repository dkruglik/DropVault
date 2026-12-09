import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { StockResponseSchema, UnitsResponseSchema } from '@dropvault/shared';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import { createFixture, createNumberedOffer, createOfferWithStock, type Fixture } from '../../../../tests/helpers/fixtures.js';
import { get, logIn, send, type Session } from '../../../../tests/helpers/inventory-http.js';
import { setPasswords, T_OPEN } from '../../../../tests/helpers/inventory.js';
import { buildTestApp } from '../../../../tests/helpers/test-app.js';
import { FakeClock } from '../../../shared/clock/index.js';
import { createPrismaClient } from '../../../shared/db/prisma-client.js';

const prisma = createPrismaClient();
let fx: Fixture;
let app: FastifyInstance;
let buyer: Session;
let other: Session;

beforeAll(async () => {
  fx = await createFixture(prisma, 'stockunits');
  await setPasswords(prisma, [fx.buyerId, fx.beneficiaryId]);
  app = buildTestApp(prisma, { clock: new FakeClock(T_OPEN) });
  await app.ready();
  buyer = await logIn(app, `${fx.prefix}-buyer`);
  other = await logIn(app, `${fx.prefix}-ben`);
}, 60_000);
afterAll(async () => {
  await app.close();
  await prisma.session.deleteMany({ where: { playerId: { in: [fx.buyerId, fx.beneficiaryId] } } });
  await cleanupFixture(prisma, fx);
  await prisma.$disconnect();
});

describe('GET /api/offers/:id/stock', () => {
  it('returns fresh counters with serverNow and no-store, anonymously', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 8 });
    const first = await get(app, `/api/offers/${offerId}/stock`);
    expect(first.headers['cache-control']).toBe('no-store');
    expect(StockResponseSchema.parse(first.json())).toMatchObject({ offerId, total: 8, available: 8, reserved: 0, sold: 0, serverNow: T_OPEN.toISOString() });
    await send(app, buyer, 'POST', '/api/reservations', { offerId, quantity: 2 });
    expect((await get(app, `/api/offers/${offerId}/stock`)).json()).toMatchObject({ available: 6, reserved: 2 });
  });

  it('answers 404 for an unknown offer and 400 for a malformed id', async () => {
    expect((await get(app, '/api/offers/3f1c0d52-6f0e-4d49-8f43-0d1f2f6c9a11/stock')).statusCode).toBe(404);
    expect((await get(app, '/api/offers/nope/stock')).statusCode).toBe(400);
  });
});

describe('GET /api/offers/:id/units', () => {
  it('lists every serial with its state and marks only the caller\'s own active hold as mine', async () => {
    const offerId = await createNumberedOffer(prisma, fx, 5, { perPlayerLimit: 5 });
    await send(app, buyer, 'POST', '/api/reservations', { offerId, quantity: 2, serials: [1, 2] });
    await send(app, other, 'POST', '/api/reservations', { offerId, quantity: 1, serials: [4] });
    const mine = await get(app, `/api/offers/${offerId}/units`, buyer);
    expect(mine.headers['cache-control']).toBe('no-store');
    const body = UnitsResponseSchema.parse(mine.json());
    expect(body.serverNow).toBe(T_OPEN.toISOString());
    expect(body.units.map((u) => u.serial)).toEqual([1, 2, 3, 4, 5]);
    expect(body.units.map((u) => [u.status, u.mine])).toEqual([
      ['reserved', true], ['reserved', true], ['free', false], ['reserved', false], ['free', false],
    ]);
    const anonymous = UnitsResponseSchema.parse((await get(app, `/api/offers/${offerId}/units`)).json());
    expect(anonymous.units.some((u) => u.mine)).toBe(false);
    expect(anonymous.units.filter((u) => u.status === 'reserved')).toHaveLength(3);
  });

  it('is not served for a pooled offer (404)', async () => {
    const offerId = await createOfferWithStock(prisma, fx);
    expect((await get(app, `/api/offers/${offerId}/units`)).statusCode).toBe(404);
  });

  it('does not read from the catalog cache: a hold shows at once', async () => {
    const offerId = await createNumberedOffer(prisma, fx, 3);
    await get(app, '/api/offers');
    await send(app, buyer, 'POST', '/api/reservations', { offerId, quantity: 1, serials: [3] });
    const body = UnitsResponseSchema.parse((await get(app, `/api/offers/${offerId}/units`, buyer)).json());
    expect(body.units[2]).toEqual({ serial: 3, status: 'reserved', mine: true });
  });
});
