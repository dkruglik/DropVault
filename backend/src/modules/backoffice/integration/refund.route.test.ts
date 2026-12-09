import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminOrderResponseSchema } from '@dropvault/shared';
import { createNumberedOffer, createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { get, send } from '../../../../tests/helpers/inventory-http.js';
import { purchasesEnv, type PurchasesEnv } from '../../../../tests/helpers/purchases-env.js';

let env: PurchasesEnv;
beforeAll(async () => { env = await purchasesEnv('adminrefund'); }, 60_000);
afterAll(() => env.close());
// Pin the job: the route must not start it, the test ticks it by hand (D43).
beforeEach(() => { vi.spyOn(env.app.scheduler as NonNullable<typeof env.app.scheduler>, 'kick').mockImplementation(() => undefined); });

const refund = (orderId: string) => send(env.app, env.admin, 'POST', `/api/admin/orders/${orderId}/refund`);
const refunded = async (orderId: string): Promise<void> => {
  expect(await env.app.scheduler?.tick('refund')).toBe('ran');
  expect((await env.prisma.order.findUniqueOrThrow({ where: { id: orderId } })).status).toBe('refunded');
};
const reserve = (offerId: string) => send(env.app, env.buyer, 'POST', '/api/reservations', { offerId, quantity: 1 });

describe('REQ-33 manual refund (D23, F8)', () => {
  it('sets refund_pending, the job refunds; units stay sold, quota is freed, audit row written', async () => {
    const offerId = await createNumberedOffer(env.prisma, env.fx, 3, { perPlayerLimit: 1 });
    const placed = await env.confirmed(offerId, { quantity: 1, serials: [2] });
    expect((await reserve(offerId)).statusCode).toBe(409);

    const res = await refund(placed.orderId);
    expect(res.statusCode).toBe(200);
    const { order } = AdminOrderResponseSchema.parse(res.json());
    expect(order).toMatchObject({ id: placed.orderId, status: 'refund_pending', refundReason: 'admin' });
    expect(env.provider.refundCalls.filter((c) => c.orderId === placed.orderId)).toHaveLength(0);

    await refunded(placed.orderId);
    expect(await env.prisma.order.findUniqueOrThrow({ where: { id: placed.orderId } })).toMatchObject({
      status: 'refunded', paymentStatus: 'refunded', refundReason: 'admin',
    });
    expect(env.provider.refundCalls.filter((c) => c.orderId === placed.orderId)).toHaveLength(1);
    expect(await env.prisma.offerStock.findUniqueOrThrow({ where: { offerId } })).toMatchObject({ sold: 1, available: 2 });
    expect(await env.prisma.unit.findFirstOrThrow({ where: { offerId, serial: 2 } })).toMatchObject({ status: 'sold' });
    expect(await env.prisma.auditLog.count({ where: { targetId: placed.orderId, action: 'order.refund', actorId: env.adminId } })).toBe(1);
    expect((await reserve(offerId)).statusCode).toBe(201);
  });

  it('a second refund is 409 NOT_REFUNDABLE and so is refunding a pending order', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5, perPlayerLimit: 5 });
    const placed = await env.confirmed(offerId, { quantity: 1 });
    expect((await refund(placed.orderId)).statusCode).toBe(200);
    const again = await refund(placed.orderId);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ error: { code: 'NOT_REFUNDABLE' } });
    const hold = await env.app.inventory.reserve.reserve({ buyerId: env.fx.buyerId, offerId, quantity: 1 });
    const { orderId } = await (env.app.payments?.checkout.checkout(hold.reservationId, env.fx.buyerId) ?? Promise.reject(new Error('no payments')));
    expect((await refund(orderId)).json()).toMatchObject({ error: { code: 'NOT_REFUNDABLE' } });
    expect(await env.prisma.auditLog.count({ where: { targetId: placed.orderId, action: 'order.refund' } })).toBe(1);
  });

});

describe('REQ-33 refund guards and gifts', () => {
  it('two parallel refunds of one order: one 200, one 409 NOT_REFUNDABLE, exactly one audit row', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5, perPlayerLimit: 5 });
    const placed = await env.confirmed(offerId, { quantity: 1 });
    const results = await Promise.all([refund(placed.orderId), refund(placed.orderId)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.statusCode === 409)?.json()).toMatchObject({ error: { code: 'NOT_REFUNDABLE' } });
    expect(await env.prisma.auditLog.count({ where: { targetId: placed.orderId, action: 'order.refund' } })).toBe(1);
  });

  it('answers 404 for an unknown order and needs CSRF', async () => {
    expect((await refund('00000000-0000-4000-8000-000000000000')).statusCode).toBe(404);
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5, perPlayerLimit: 5 });
    const placed = await env.confirmed(offerId, { quantity: 1 });
    const res = await env.app.inject({
      method: 'POST', url: `/api/admin/orders/${placed.orderId}/refund`,
      headers: { cookie: env.admin.jar.header(), origin: 'http://localhost:5173' },
    });
    expect(res.statusCode).toBe(403);
    expect(await env.prisma.order.findUniqueOrThrow({ where: { id: placed.orderId } })).toMatchObject({ status: 'confirmed' });
  });

  it('a refunded gift order: the claim link answers 410 REVOKED and the detail shows the refund', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5, perPlayerLimit: 5 });
    const placed = await env.confirmed(offerId, { quantity: 1, gift: true });
    expect(await env.tickOutbox()).toBe('ran');
    const token = env.lastToken();
    expect((await refund(placed.orderId)).statusCode).toBe(200);
    await refunded(placed.orderId);
    const claim = await send(env.app, env.ben, 'POST', `/api/gifts/claim/${token}`);
    expect(claim.statusCode).toBe(410);
    expect(claim.json()).toMatchObject({ error: { code: 'REVOKED' } });
    const detail = AdminOrderResponseSchema.parse((await get(env.app, `/api/admin/orders/${placed.orderId}`, env.admin)).json());
    expect(detail.order).toMatchObject({ status: 'refunded', refundReason: 'admin' });
  });
});
