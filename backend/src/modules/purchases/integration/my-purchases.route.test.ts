import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MyPurchasesResponseSchema, OrderResponseSchema, REFUND_REASONS, type Purchase, type RefundReason } from '@dropvault/shared';
import { createNumberedOffer, createOfferWithStock, createReservation, orderData } from '../../../../tests/helpers/fixtures.js';
import { get } from '../../../../tests/helpers/inventory-http.js';
import { deliver, placeOrder } from '../../../../tests/helpers/payments.js';
import { purchasesEnv, type PurchasesEnv } from '../../../../tests/helpers/purchases-env.js';

let env: PurchasesEnv;
beforeAll(async () => { env = await purchasesEnv('mypurch'); }, 60_000);
afterAll(() => env.close());

async function list(session = env.buyer, query = ''): Promise<{ purchases: Purchase[]; hasMore: boolean }> {
  const res = await get(env.app, `/api/me/purchases${query}`, session);
  expect(res.statusCode).toBe(200);
  expect(res.headers['cache-control']).toBe('no-store');
  return MyPurchasesResponseSchema.parse(res.json());
}

describe('GET /api/me/purchases (REQ-23)', () => {
  it('shows offer, serials, time, status and a receipt of a confirmed numbered order', async () => {
    const offerId = await createNumberedOffer(env.prisma, env.fx, 6);
    const placed = await env.confirmed(offerId, { quantity: 2, serials: [3, 4] });
    const mine = (await list()).purchases.find((p) => p.orderId === placed.orderId);
    const receipt = await env.prisma.receipt.findUniqueOrThrow({ where: { orderId: placed.orderId } });
    expect(mine).toMatchObject({
      offerId, offerTitle: `${env.fx.prefix} offer`, quantity: 2, serials: [3, 4], status: 'confirmed', refundReason: null,
      receiptId: receipt.id, direction: 'own', giftClaim: null, buyerHandle: `${env.fx.prefix}-buyer`,
    });
    expect(mine?.confirmedAt).toBe(env.clock.now().toISOString());
  });

  it('lists a gift for both sides: sent for the buyer, received for the recipient, with the claim state', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 10, perPlayerLimit: 5 });
    const placed = await env.confirmed(offerId, { quantity: 1, gift: true });
    const sent = (await list(env.buyer)).purchases.find((p) => p.orderId === placed.orderId);
    const received = (await list(env.ben)).purchases.find((p) => p.orderId === placed.orderId);
    expect(sent).toMatchObject({ direction: 'sent', giftClaim: 'unclaimed', beneficiaryHandle: `${env.fx.prefix}-ben` });
    expect(received).toMatchObject({ direction: 'received', giftClaim: 'unclaimed', buyerHandle: `${env.fx.prefix}-buyer` });
  });

  it('leaves out an order that is only pending payment', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 10 });
    const placed = await placeOrder(env.app, env.prisma, env.fx, offerId);
    expect((await list()).purchases.some((p) => p.orderId === placed.orderId)).toBe(false);
  });

  it('pages: pageSize 1 reports hasMore and newest first', async () => {
    const first = await list(env.buyer, '?page=1&pageSize=1');
    const second = await list(env.buyer, '?page=2&pageSize=1');
    expect(first.purchases).toHaveLength(1);
    expect(first.hasMore).toBe(true);
    expect(second.purchases[0]?.orderId).not.toBe(first.purchases[0]?.orderId);
    expect((await get(env.app, '/api/me/purchases?pageSize=101', env.buyer)).statusCode).toBe(400);
    expect((await get(env.app, '/api/me/purchases')).statusCode).toBe(401);
  });
});

describe('refunded orders carry refundReason (all four) and match GET /api/orders/:id', () => {
  it.each(REFUND_REASONS)('reason %s', async (reason: RefundReason) => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 10, perPlayerLimit: 5 });
    const reservationId = await createReservation(env.prisma, env.fx, offerId);
    const order = await env.prisma.order.create({
      data: orderData(env.fx, offerId, reservationId, {
        beneficiaryId: env.fx.buyerId, status: 'refunded', paymentStatus: 'refunded', refundReason: reason, serials: [],
        paidAt: env.clock.now(), refundedAt: env.clock.now(),
      }),
    });
    const purchase = (await list()).purchases.find((p) => p.orderId === order.id);
    expect(purchase).toMatchObject({ status: 'refunded', refundReason: reason, receiptId: null });
    const polled = OrderResponseSchema.parse((await get(env.app, `/api/orders/${order.id}`, env.buyer)).json());
    expect(polled.order).toMatchObject({ status: 'refunded', refundReason: reason, serials: purchase?.serials });
  });

  it('shows the serials actually sold after a late payment took other units', async () => {
    const offerId = await createNumberedOffer(env.prisma, env.fx, 6);
    const placed = await placeOrder(env.app, env.prisma, env.fx, offerId, { quantity: 2, serials: [1, 2] });
    env.clock.advance(8 * 60_000);
    await env.app.inventory.reserve.reserve({ buyerId: env.fx.beneficiaryId, offerId, quantity: 1, serials: [1] });
    expect((await deliver(env.app, env.clock, { type: 'succeeded', sessionId: placed.sessionId, orderId: placed.orderId, body: { amount: 1000 } })).statusCode).toBe(200);
    const sold = (await env.prisma.unit.findMany({ where: { orderId: placed.orderId }, orderBy: { serial: 'asc' } })).map((u) => u.serial);
    expect(sold).toHaveLength(2);
    expect(sold).not.toContain(1);
    const purchase = (await list()).purchases.find((p) => p.orderId === placed.orderId);
    expect(purchase?.serials).toEqual(sold);
    const polled = OrderResponseSchema.parse((await get(env.app, `/api/orders/${placed.orderId}`, env.buyer)).json());
    expect(polled.order.serials).toEqual(sold);
  });
});
