import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AdminOrderResponseSchema, AdminOrdersResponseSchema } from '@dropvault/shared';
import { createNumberedOffer, createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { get } from '../../../../tests/helpers/inventory-http.js';
import { deliver } from '../../../../tests/helpers/payments.js';
import { purchasesEnv, type PurchasesEnv } from '../../../../tests/helpers/purchases-env.js';

let env: PurchasesEnv;
beforeAll(async () => { env = await purchasesEnv('adminorders'); }, 60_000);
afterAll(() => env.close());

const list = async (query: string) =>
  AdminOrdersResponseSchema.parse((await get(env.app, `/api/admin/orders?${query}`, env.admin)).json());

describe('REQ-30 orders with webhook history (D42)', () => {
  it('lists player handles, quantity, serials, time and payment status; the detail adds every delivery with its outcome', async () => {
    const offerId = await createNumberedOffer(env.prisma, env.fx, 5);
    const placed = await env.confirmed(offerId, { quantity: 2, serials: [2, 4] });
    const order = await env.prisma.order.findUniqueOrThrow({ where: { id: placed.orderId } });
    for (let i = 0; i < 3; i += 1) {
      await deliver(env.app, env.clock, { type: 'succeeded', sessionId: placed.sessionId, orderId: placed.orderId, body: { amount: Number(order.amountMinor) } });
    }
    const page = await list(`offerId=${offerId}`);
    expect(page.total).toBe(1);
    expect(page.orders[0]).toMatchObject({
      id: placed.orderId, buyerHandle: `${env.fx.prefix}-buyer`, beneficiaryHandle: `${env.fx.prefix}-buyer`, quantity: 2, serials: [2, 4],
      status: 'confirmed', paymentStatus: 'succeeded', refundReason: null, offerTitle: `${env.fx.prefix} offer`,
    });
    const detail = await get(env.app, `/api/admin/orders/${placed.orderId}`, env.admin);
    expect(detail.headers['cache-control']).toBe('no-store');
    const { order: shown } = AdminOrderResponseSchema.parse(detail.json());
    expect(shown.deliveries).toHaveLength(4);
    expect(shown.deliveries.map((d) => d.outcome).sort()).toEqual(['applied', 'duplicate', 'duplicate', 'duplicate']);
    expect(shown.deliveries.every((d) => d.providerEventId !== '' && d.receivedAt !== '')).toBe(true);
  });

  it('shows a gift with its beneficiary and filters by status', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5, perPlayerLimit: 5 });
    const gift = await env.confirmed(offerId, { quantity: 1, gift: true });
    const pending = await env.app.inventory.reserve.reserve({ buyerId: env.fx.buyerId, offerId, quantity: 1 });
    await env.app.payments?.checkout.checkout(pending.reservationId, env.fx.buyerId);
    const confirmed = await list(`offerId=${offerId}&status=confirmed`);
    expect(confirmed.orders.map((o) => o.id)).toEqual([gift.orderId]);
    expect(confirmed.orders[0]).toMatchObject({ buyerHandle: `${env.fx.prefix}-buyer`, beneficiaryHandle: `${env.fx.prefix}-ben` });
    expect((await list(`offerId=${offerId}&status=pending_payment`)).total).toBe(1);
    expect((await list(`offerId=${offerId}`)).total).toBe(2);
  });

});

describe('REQ-30 orders filters', () => {
  it('status=refund_failed lists only the orders whose refund gave up', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5, perPlayerLimit: 5 });
    const failed = await env.confirmed(offerId, { quantity: 1 });
    await env.confirmed(offerId, { quantity: 1 });
    await env.prisma.order.update({
      where: { id: failed.orderId },
      data: { status: 'refund_failed', refundReason: 'late_sold_out', refundAttempts: 6, nextRefundAt: null },
    });
    const page = await list(`offerId=${offerId}&status=refund_failed`);
    expect(page.orders.map((o) => o.id)).toEqual([failed.orderId]);
    expect(page.orders[0]).toMatchObject({ status: 'refund_failed', refundReason: 'late_sold_out', refundAttempts: 6 });
  });

  it('paginates newest first and answers 404 for an unknown order, 400 for a bad filter', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5, perPlayerLimit: 5 });
    await env.confirmed(offerId, { quantity: 1 });
    await env.confirmed(offerId, { quantity: 1 });
    const first = await list(`offerId=${offerId}&pageSize=1`);
    const second = await list(`offerId=${offerId}&pageSize=1&page=2`);
    expect([first.total, first.orders.length, second.orders.length]).toEqual([2, 1, 1]);
    expect(first.orders[0]?.id).not.toBe(second.orders[0]?.id);
    expect((await get(env.app, '/api/admin/orders/00000000-0000-4000-8000-000000000000', env.admin)).statusCode).toBe(404);
    expect((await get(env.app, '/api/admin/orders?status=bogus', env.admin)).statusCode).toBe(400);
    expect((await get(env.app, '/api/admin/orders?page=1001', env.admin)).statusCode).toBe(400);
    expect((await get(env.app, '/api/admin/drops?page=1001', env.admin)).statusCode).toBe(400);
  });
});
