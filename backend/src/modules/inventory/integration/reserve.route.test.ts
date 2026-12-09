import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ReserveResponseSchema } from '@dropvault/shared';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import { createFixture, createNumberedOffer, createOfferWithStock, T0, type Fixture } from '../../../../tests/helpers/fixtures.js';
import { get, logIn, send, type Session } from '../../../../tests/helpers/inventory-http.js';
import { readStock, setPasswords, T_OPEN } from '../../../../tests/helpers/inventory.js';
import { CookieJar, fetchCsrf, postJson, TEST_WEB_ORIGIN } from '../../../../tests/helpers/http-session.js';
import { buildTestApp } from '../../../../tests/helpers/test-app.js';
import { FakeClock } from '../../../shared/clock/index.js';
import { createPrismaClient } from '../../../shared/db/prisma-client.js';

const prisma = createPrismaClient();
let fx: Fixture;
let app: FastifyInstance;
let buyer: Session;

beforeAll(async () => {
  fx = await createFixture(prisma, 'resroute');
  await setPasswords(prisma, [fx.buyerId, fx.beneficiaryId]);
  app = buildTestApp(prisma, { clock: new FakeClock(T_OPEN) });
  await app.ready();
  buyer = await logIn(app, `${fx.prefix}-buyer`);
}, 60_000);
afterAll(async () => {
  await app.close();
  await prisma.session.deleteMany({ where: { playerId: { in: [fx.buyerId, fx.beneficiaryId] } } });
  await cleanupFixture(prisma, fx);
  await prisma.$disconnect();
});

describe('POST /api/reservations', () => {
  it('creates a hold: 201 with id, expiry, server time, and reads back through GET', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 5 });
    const res = await send(app, buyer, 'POST', '/api/reservations', { offerId, quantity: 2 });
    expect(res.statusCode).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = ReserveResponseSchema.parse(res.json());
    expect(Date.parse(body.expiresAt) - Date.parse(body.serverNow)).toBe(7 * 60_000);
    const read = await get(app, `/api/reservations/${body.reservationId}`, buyer);
    expect(read.json()).toMatchObject({ reservation: { id: body.reservationId, offerId, quantity: 2, status: 'active' } });
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 3, reserved: 2 });
  });

  it('returns the serials for a numbered drop, specific or any', async () => {
    const offerId = await createNumberedOffer(prisma, fx, 5, { perPlayerLimit: 5 });
    const specific = await send(app, buyer, 'POST', '/api/reservations', { offerId, quantity: 2, serials: [4, 2] });
    expect(ReserveResponseSchema.parse(specific.json()).serials).toEqual([2, 4]);
    const any = await send(app, buyer, 'POST', '/api/reservations', { offerId, quantity: 1 });
    expect(ReserveResponseSchema.parse(any.json()).serials).toEqual([1]);
    const taken = await send(app, buyer, 'POST', '/api/reservations', { offerId, quantity: 1, serials: [2] });
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toEqual({ error: { code: 'SERIAL_TAKEN', message: expect.any(String), fields: ['2'] } });
  });

  it('answers the error codes of F1 with their statuses', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 1, perPlayerLimit: 1 });
    expect((await send(app, buyer, 'POST', '/api/reservations', { offerId, quantity: 2 })).json())
      .toMatchObject({ error: { code: 'LIMIT_EXCEEDED' } });
    const gift = await send(app, buyer, 'POST', '/api/reservations', { offerId, quantity: 1, recipientHandle: `${fx.prefix}-ben` });
    expect(gift.statusCode).toBe(201);
    const soldOut = await send(app, buyer, 'POST', '/api/reservations', { offerId, quantity: 1 });
    expect(soldOut.statusCode).toBe(409);
    expect(soldOut.json()).toMatchObject({ error: { code: 'SOLD_OUT' } });
    const unknown = await send(app, buyer, 'POST', '/api/reservations', { offerId, quantity: 1, recipientHandle: 'nobody-here' });
    expect(unknown.statusCode).toBe(404);
    expect(unknown.json()).toMatchObject({ error: { code: 'RECIPIENT_NOT_FOUND' } });
  });

});

describe('POST /api/reservations rejections', () => {
  it('rejects an unopened, ended or paused drop with 422 and leaves stock unchanged (REQ-6)', async () => {
    const upcoming = await createOfferWithStock(prisma, fx, { opensAt: new Date(T_OPEN.getTime() + 60_000) });
    const ended = await createOfferWithStock(prisma, fx, { opensAt: new Date(T0.getTime() - 7_200_000), endsAt: T0 });
    const paused = await createOfferWithStock(prisma, fx, { pausedAt: T0 });
    for (const [offerId, code] of [[upcoming, 'NOT_OPEN'], [ended, 'ENDED'], [paused, 'PAUSED']] as const) {
      const res = await send(app, buyer, 'POST', '/api/reservations', { offerId, quantity: 1 });
      expect(res.statusCode).toBe(422);
      expect(res.json()).toMatchObject({ error: { code } });
      expect(await readStock(prisma, offerId)).toMatchObject({ available: 10, reserved: 0 });
    }
  });

  it('validates the body and refuses an expiry field with 400', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 5 });
    for (const body of [{ offerId, quantity: 0 }, { offerId: 'x', quantity: 1 }, { offerId, quantity: 1, expiresAt: '2030-01-01T00:00:00Z' }]) {
      expect((await send(app, buyer, 'POST', '/api/reservations', body)).statusCode).toBe(400);
    }
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 5, reserved: 0 });
  });

  it('needs a session (401), a CSRF token and the right Origin (403), changing no stock (REQ-34)', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 5 });
    const payload = { offerId, quantity: 1 };
    const anonJar = new CookieJar();
    const anonToken = await fetchCsrf(app, anonJar);
    const anon = await postJson(app, anonJar, '/api/reservations', payload, { token: anonToken });
    expect(anon.statusCode).toBe(401);
    const noCsrf = await app.inject({
      method: 'POST', url: '/api/reservations', headers: { cookie: buyer.jar.header(), origin: TEST_WEB_ORIGIN }, payload,
    });
    expect(noCsrf.statusCode).toBe(403);
    const foreign = await app.inject({
      method: 'POST', url: '/api/reservations',
      headers: { cookie: buyer.jar.header(), origin: 'http://evil.example', 'x-csrf-token': buyer.csrf }, payload,
    });
    expect(foreign.statusCode).toBe(403);
    expect(foreign.json()).toMatchObject({ error: { code: 'ORIGIN_INVALID' } });
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 5, reserved: 0 });
  });
});

describe('GET /api/reservations/:id', () => {
  it('is visible only to the buyer', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 5 });
    const created = await send(app, buyer, 'POST', '/api/reservations', { offerId, quantity: 1 });
    const id = (created.json() as { reservationId: string }).reservationId;
    const other = await logIn(app, `${fx.prefix}-ben`);
    expect((await get(app, `/api/reservations/${id}`, other)).statusCode).toBe(404);
    expect((await get(app, `/api/reservations/${id}`)).statusCode).toBe(401);
    expect((await get(app, '/api/reservations/not-a-uuid', buyer)).statusCode).toBe(400);
  });
});
