import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CheckoutResponseSchema, OrderResponseSchema } from '@dropvault/shared';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import { createFixture, createOfferWithStock, type Fixture } from '../../../../tests/helpers/fixtures.js';
import { get, logIn, send, type Session } from '../../../../tests/helpers/inventory-http.js';
import { readStock, setPasswords, T_OPEN } from '../../../../tests/helpers/inventory.js';
import { FakeProvider, paymentsDeps } from '../../../../tests/helpers/payments.js';
import { buildTestApp } from '../../../../tests/helpers/test-app.js';
import { FakeClock } from '../../../shared/clock/index.js';
import { createPrismaClient } from '../../../shared/db/prisma-client.js';
import { MockPayAdapter } from '../infrastructure/mockpay.adapter.js';

const prisma = createPrismaClient();
const clock = new FakeClock(T_OPEN);
const provider = new FakeProvider();
let fx: Fixture;
let app: FastifyInstance;
let buyer: Session;
let other: Session;

beforeAll(async () => {
  fx = await createFixture(prisma, 'checkout');
  await setPasswords(prisma, [fx.buyerId, fx.beneficiaryId]);
  app = buildTestApp(prisma, { clock, payments: paymentsDeps(provider) });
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

async function hold(session: Session = buyer, totalUnits = 5): Promise<{ offerId: string; reservationId: string }> {
  const offerId = await createOfferWithStock(prisma, fx, { totalUnits });
  const res = await send(app, session, 'POST', '/api/reservations', { offerId, quantity: 2 });
  return { offerId, reservationId: (res.json() as { reservationId: string }).reservationId };
}

describe('POST /api/reservations/:id/checkout (F4)', () => {
  it('creates a pending order with the price copy, stores the session and returns the pay page URL', async () => {
    const { reservationId } = await hold();
    const res = await send(app, buyer, 'POST', `/api/reservations/${reservationId}/checkout`);
    expect(res.statusCode).toBe(200);
    const body = CheckoutResponseSchema.parse(res.json());
    expect(body.redirectUrl).toBe(`http://localhost:8081/pay/cs_${body.orderId}`);
    const order = await prisma.order.findUniqueOrThrow({ where: { id: body.orderId } });
    expect(order).toMatchObject({
      status: 'pending_payment', paymentStatus: 'pending', quantity: 2, unitPriceMinor: 500n, amountMinor: 1000n,
      providerSessionId: `cs_${body.orderId}`, paidAt: null,
    });
    expect(provider.sessionCalls.at(-1)).toEqual({ orderId: body.orderId, amountMinor: 1000, currency: 'USD' });
  });

  it('is idempotent: a second checkout reuses the order and the provider key', async () => {
    const { reservationId } = await hold();
    const first = CheckoutResponseSchema.parse((await send(app, buyer, 'POST', `/api/reservations/${reservationId}/checkout`)).json());
    const second = CheckoutResponseSchema.parse((await send(app, buyer, 'POST', `/api/reservations/${reservationId}/checkout`)).json());
    expect(second).toEqual(first);
    expect(await prisma.order.count({ where: { reservationId } })).toBe(1);
  });
});

describe('POST /api/reservations/:id/checkout (F4), the return URL and rejections', () => {
  it('never confirms from the return URL or the client: the order stays pending until a signed webhook', async () => {
    const { offerId, reservationId } = await hold();
    const { orderId } = CheckoutResponseSchema.parse((await send(app, buyer, 'POST', `/api/reservations/${reservationId}/checkout`)).json());
    const polled = await get(app, `/api/orders/${orderId}?status=succeeded&payment=succeeded`, buyer);
    const parsed = OrderResponseSchema.parse(polled.json());
    expect(parsed.order).toMatchObject({ status: 'pending_payment', displayStatus: 'pending', receiptId: null, serials: [] });
    expect(polled.headers['cache-control']).toBe('no-store');
    expect(await readStock(prisma, offerId)).toMatchObject({ reserved: 2, sold: 0 });
  });

  it('answers 404 to another player and for an unknown reservation, 403 without CSRF', async () => {
    const { reservationId } = await hold();
    expect((await send(app, other, 'POST', `/api/reservations/${reservationId}/checkout`)).statusCode).toBe(404);
    expect((await send(app, buyer, 'POST', '/api/reservations/3f1c0d52-6f0e-4d49-8f43-0d1f2f6c9a11/checkout')).statusCode).toBe(404);
    const noCsrf = await app.inject({
      method: 'POST', url: `/api/reservations/${reservationId}/checkout`,
      headers: { cookie: buyer.jar.header(), origin: 'http://localhost:5173' },
    });
    expect(noCsrf.statusCode).toBe(403);
  });

  it('answers 409 RESERVATION_NOT_ACTIVE for a cancelled or an expired hold', async () => {
    const cancelled = await hold();
    await send(app, buyer, 'DELETE', `/api/reservations/${cancelled.reservationId}`);
    const res = await send(app, buyer, 'POST', `/api/reservations/${cancelled.reservationId}/checkout`);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { code: 'RESERVATION_NOT_ACTIVE' } });
    const late = await hold();
    clock.advance(8 * 60_000);
    const expired = await send(app, buyer, 'POST', `/api/reservations/${late.reservationId}/checkout`);
    clock.advance(-8 * 60_000);
    expect(expired.json()).toMatchObject({ error: { code: 'RESERVATION_NOT_ACTIVE' } });
  });

  it('answers 502 PROVIDER_UNAVAILABLE with an errorId, keeps the hold, and a retry succeeds with the same order', async () => {
    const { reservationId } = await hold();
    provider.failSessions = 1;
    const failed = await send(app, buyer, 'POST', `/api/reservations/${reservationId}/checkout`);
    expect(failed.statusCode).toBe(502);
    expect(failed.json()).toMatchObject({
      error: { code: 'PROVIDER_UNAVAILABLE', message: 'The payment provider is unavailable, try again', errorId: expect.stringMatching(/^[0-9a-f]{16}$/) },
    });
    expect(await prisma.reservation.findUniqueOrThrow({ where: { id: reservationId } })).toMatchObject({ status: 'active' });
    const pending = await prisma.order.findUniqueOrThrow({ where: { reservationId } });
    expect(pending.providerSessionId).toBeNull();
    const retried = CheckoutResponseSchema.parse((await send(app, buyer, 'POST', `/api/reservations/${reservationId}/checkout`)).json());
    expect(retried.orderId).toBe(pending.id);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: pending.id } })).providerSessionId).toBe(`cs_${pending.id}`);
  });
});

describe('checkout through the MockPayAdapter (timeout and same Idempotency-Key)', () => {
  it('times out into 502, keeps the hold, and the retry reuses the key and gets the same session', async () => {
    const keys: string[] = [];
    let hang = true;
    const fetchFn: typeof fetch = (_url, init) => {
      keys.push(new Headers(init?.headers).get('idempotency-key') ?? '');
      if (hang) return new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal?.reason)));
      return Promise.resolve(new Response(JSON.stringify({
        id: 'cs_fixed', status: 'open', redirectUrl: 'http://localhost:8081/pay/cs_fixed', amount: 1000, currency: 'USD',
        metadata: { order_id: 'x' },
      }), { status: 200 }));
    };
    const adapter = new MockPayAdapter({ baseUrl: 'http://mock-pay:8081', apiKey: 'k'.repeat(32), fetchFn, timeoutMs: 25 });
    const slowApp = buildTestApp(prisma, { clock, payments: paymentsDeps(adapter) });
    await slowApp.ready();
    try {
      const { reservationId } = await hold();
      const timedOut = await send(slowApp, buyer, 'POST', `/api/reservations/${reservationId}/checkout`);
      expect(timedOut.statusCode).toBe(502);
      expect(timedOut.json()).toMatchObject({ error: { code: 'PROVIDER_UNAVAILABLE', errorId: expect.any(String) } });
      expect(await prisma.reservation.findUniqueOrThrow({ where: { id: reservationId } })).toMatchObject({ status: 'active' });
      hang = false;
      const ok = await send(slowApp, buyer, 'POST', `/api/reservations/${reservationId}/checkout`);
      expect(ok.statusCode).toBe(200);
      expect(ok.json()).toMatchObject({ redirectUrl: 'http://localhost:8081/pay/cs_fixed' });
      const order = await prisma.order.findUniqueOrThrow({ where: { reservationId } });
      expect(keys).toEqual([`checkout:${order.id}`, `checkout:${order.id}`]);
    } finally {
      await slowApp.close();
    }
  });
});
