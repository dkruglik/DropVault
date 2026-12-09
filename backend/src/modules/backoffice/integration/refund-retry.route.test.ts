import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { KpiResponseSchema } from '@dropvault/shared';
import { createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { get, send } from '../../../../tests/helpers/inventory-http.js';
import { purchasesEnv, type PurchasesEnv } from '../../../../tests/helpers/purchases-env.js';

let env: PurchasesEnv;
beforeAll(async () => { env = await purchasesEnv('adminretry'); }, 60_000);
afterAll(() => env.close());
// Pin the job: the route must not start it, the test ticks it by hand (D43).
beforeEach(() => { vi.spyOn(env.app.scheduler as NonNullable<typeof env.app.scheduler>, 'kick').mockImplementation(() => undefined); });

const retry = (orderId: string) => send(env.app, env.admin, 'POST', `/api/admin/orders/${orderId}/refund-retry`);
const kpi = async () => {
  const res = await get(env.app, '/api/admin/kpi', env.admin);
  expect(res.headers['cache-control']).toBe('no-store');
  return KpiResponseSchema.parse(res.json());
};

/** A paid order whose refund gave up (6 failed attempts, `late_sold_out`, paid long ago). */
async function failedRefundOrder(): Promise<string> {
  const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5, perPlayerLimit: 5 });
  const placed = await env.confirmed(offerId, { quantity: 1 });
  await env.prisma.order.update({
    where: { id: placed.orderId },
    data: {
      status: 'refund_failed', refundReason: 'late_sold_out', refundAttempts: 6, nextRefundAt: null,
      paidAt: new Date(env.clock.now().getTime() - 3_600_000),
    },
  });
  return placed.orderId;
}

describe('REQ-21 Retry refund and the KPI tile (D22, F8)', () => {
  it('the KPI counts refund_failed and paid-but-unfulfilled; Retry refund resets attempts, audits, refunds and the tile returns', async () => {
    const before = await kpi();
    const orderId = await failedRefundOrder();
    expect(await kpi()).toEqual({ paidUnfulfilled: before.paidUnfulfilled + 1, refundFailed: before.refundFailed + 1 });

    const res = await retry(orderId);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ order: { id: orderId, status: 'refund_pending', refundAttempts: 0 } });
    expect(await env.prisma.auditLog.count({ where: { targetId: orderId, action: 'order.refund_retry', actorId: env.adminId } })).toBe(1);

    expect(await env.prisma.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'refund_pending', refundAttempts: 0 });
    expect(await env.app.scheduler?.tick('refund')).toBe('ran');
    expect(await env.prisma.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'refunded' });
    expect(await kpi()).toEqual(before);
  });

  it('only refund_failed can be retried: confirmed, refunded and pending orders answer 409 NOT_REFUNDABLE', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5, perPlayerLimit: 5 });
    const confirmed = await env.confirmed(offerId, { quantity: 1 });
    const res = await retry(confirmed.orderId);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { code: 'NOT_REFUNDABLE' } });
    await env.prisma.order.update({ where: { id: confirmed.orderId }, data: { status: 'refunded', paymentStatus: 'refunded', refundReason: 'admin', paidAt: env.clock.now(), refundedAt: env.clock.now() } });
    expect((await retry(confirmed.orderId)).statusCode).toBe(409);
    expect((await retry('00000000-0000-4000-8000-000000000000')).statusCode).toBe(404);
    expect(await env.prisma.auditLog.count({ where: { targetId: confirmed.orderId } })).toBe(0);
  });

  it('an admin refund of a delivered order is not counted as paid-but-unfulfilled', async () => {
    const before = await kpi();
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5, perPlayerLimit: 5 });
    const placed = await env.confirmed(offerId, { quantity: 1 });
    env.clock.advance(120_000);
    await send(env.app, env.admin, 'POST', `/api/admin/orders/${placed.orderId}/refund`);
    expect(await kpi()).toEqual(before);
  });
});
