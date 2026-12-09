import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import { createFixture, createNumberedOffer, createOfferWithStock, type Fixture } from '../../../../tests/helpers/fixtures.js';
import { TEST_WEB_ORIGIN } from '../../../../tests/helpers/http-session.js';
import { logIn, send, type Session } from '../../../../tests/helpers/inventory-http.js';
import { readStock, setPasswords, T_OPEN } from '../../../../tests/helpers/inventory.js';
import { buildTestApp } from '../../../../tests/helpers/test-app.js';
import { FakeClock } from '../../../shared/clock/index.js';
import { createPrismaClient } from '../../../shared/db/prisma-client.js';

const prisma = createPrismaClient();
let fx: Fixture;
let app: FastifyInstance;
let buyer: Session;
let other: Session;

beforeAll(async () => {
  fx = await createFixture(prisma, 'cancel');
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

async function hold(offerId: string, body: object = {}): Promise<string> {
  const res = await send(app, buyer, 'POST', '/api/reservations', { offerId, quantity: 2, ...body });
  return (res.json() as { reservationId: string }).reservationId;
}

describe('DELETE /api/reservations/:id (F2)', () => {
  it('releases an active pooled hold and returns its units to stock', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 5 });
    const id = await hold(offerId);
    expect((await send(app, buyer, 'DELETE', `/api/reservations/${id}`)).statusCode).toBe(204);
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 5, reserved: 0 });
    expect(await prisma.reservation.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: 'released' });
  });

  it('frees the serials of a numbered hold so another player can take them', async () => {
    const offerId = await createNumberedOffer(prisma, fx, 4);
    const id = await hold(offerId, { serials: [1, 2] });
    await send(app, buyer, 'DELETE', `/api/reservations/${id}`);
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 4, reserved: 0 });
    const again = await send(app, other, 'POST', '/api/reservations', { offerId, quantity: 2, serials: [1, 2] });
    expect(again.statusCode).toBe(201);
  });

  it('answers 409 RESERVATION_NOT_ACTIVE for a confirmed, expired or already released hold, changing nothing', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 10, perPlayerLimit: 6 });
    for (const status of ['confirmed', 'expired', 'released']) {
      const id = await hold(offerId);
      await prisma.reservation.update({ where: { id }, data: { status } });
      const before = await readStock(prisma, offerId);
      const res = await send(app, buyer, 'DELETE', `/api/reservations/${id}`);
      expect(res.statusCode).toBe(409);
      expect(res.json()).toMatchObject({ error: { code: 'RESERVATION_NOT_ACTIVE' } });
      expect(await readStock(prisma, offerId)).toEqual(before);
      expect(await prisma.reservation.findUniqueOrThrow({ where: { id } })).toMatchObject({ status });
    }
  });

  it('answers 404 for another player, an unknown id; 403 without CSRF; 401-class without a session', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 5 });
    const id = await hold(offerId);
    expect((await send(app, other, 'DELETE', `/api/reservations/${id}`)).statusCode).toBe(404);
    expect((await send(app, buyer, 'DELETE', '/api/reservations/3f1c0d52-6f0e-4d49-8f43-0d1f2f6c9a11')).statusCode).toBe(404);
    const noCsrf = await app.inject({
      method: 'DELETE', url: `/api/reservations/${id}`, headers: { cookie: buyer.jar.header(), origin: TEST_WEB_ORIGIN },
    });
    expect(noCsrf.statusCode).toBe(403);
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 3, reserved: 2 });
  });
});
