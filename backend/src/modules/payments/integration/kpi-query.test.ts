import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { RefundReason } from '@dropvault/shared';
import { createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { T_OPEN } from '../../../../tests/helpers/inventory.js';
import { paymentsEnv, type PaymentsEnv } from '../../../../tests/helpers/payments-env.js';

let env: PaymentsEnv;
let offerId: string;
beforeAll(async () => {
  env = await paymentsEnv('kpi');
  offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 100, perPlayerLimit: 10 });
}, 60_000);
afterAll(() => env.close());

const SECOND = 1000;

const DAY = 86_400_000;

/**
 * Moves a fresh order straight into a state, paid `ageSeconds` before `at`. The KPI counts every order
 * in the table, so each test reads at its own day (`at`): orders of other tests are then far older and
 * counted the same before and after, and the assertions compare against a baseline.
 */
async function paidOrder(
  state: { status: 'refund_pending' | 'refund_failed' | 'confirmed'; reason: RefundReason | null; ageSeconds: number },
  at: Date,
): Promise<string> {
  env.clock.set(T_OPEN);
  const { orderId, reservationId } = await env.place(offerId, { quantity: 1 });
  const paidAt = new Date(at.getTime() - state.ageSeconds * SECOND);
  await env.prisma.order.update({
    where: { id: orderId },
    data: {
      status: state.status, paymentStatus: 'succeeded', paidAt, refundReason: state.reason,
      nextRefundAt: state.status === 'refund_pending' ? at : null,
      confirmedAt: state.status === 'confirmed' ? paidAt : null,
    },
  });
  await env.prisma.reservation.update({ where: { id: reservationId }, data: { status: 'confirmed' } });
  return orderId;
}

/** The query counts every order in the table, so each assertion compares against a baseline taken first. */
async function kpi(at: Date): Promise<{ paidUnfulfilled: number; refundFailed: number }> {
  env.clock.set(at);
  const query = env.app.payments?.paidUnfulfilled;
  if (query === undefined) throw new Error('no payments');
  return query.execute();
}

describe('PaidUnfulfilledQuery (D22)', () => {
  const REASONS = ['late_sold_out', 'late_ended', 'late_limit'] as const;

  it('counts a late_* refund_pending or refund_failed order paid 61 s ago, not one paid 59 s ago', async () => {
    const at = new Date(T_OPEN.getTime() + DAY);
    const base = await kpi(at);
    for (const reason of REASONS) await paidOrder({ status: 'refund_pending', reason, ageSeconds: 59 }, at);
    expect(await kpi(at)).toEqual(base);
    for (const reason of REASONS) await paidOrder({ status: 'refund_pending', reason, ageSeconds: 61 }, at);
    await paidOrder({ status: 'refund_failed', reason: 'late_sold_out', ageSeconds: 61 }, at);
    expect((await kpi(at)).paidUnfulfilled - base.paidUnfulfilled).toBe(4);
  });

  it('is exact at the 60 s boundary and moves with the clock, not with lease or attempt updates', async () => {
    const at = new Date(T_OPEN.getTime() + 2 * DAY);
    const base = await kpi(at);
    const id = await paidOrder({ status: 'refund_pending', reason: 'late_sold_out', ageSeconds: 30 }, at);
    expect((await kpi(at)).paidUnfulfilled).toBe(base.paidUnfulfilled);
    await env.prisma.order.update({ where: { id }, data: { refundAttempts: 3, nextRefundAt: new Date(at.getTime() + 30_000) } });
    expect((await kpi(at)).paidUnfulfilled).toBe(base.paidUnfulfilled);
    expect((await kpi(new Date(at.getTime() + 29 * SECOND))).paidUnfulfilled).toBe(base.paidUnfulfilled);
    expect((await kpi(new Date(at.getTime() + 30 * SECOND))).paidUnfulfilled).toBe(base.paidUnfulfilled + 1);
  });

  it('never counts an admin refund of a delivered order or a confirmed one, and refundFailed counts both reasons', async () => {
    const at = new Date(T_OPEN.getTime() + 3 * DAY);
    const base = await kpi(at);
    await paidOrder({ status: 'refund_pending', reason: 'admin', ageSeconds: 600 }, at);
    await paidOrder({ status: 'refund_failed', reason: 'admin', ageSeconds: 600 }, at);
    await paidOrder({ status: 'confirmed', reason: null, ageSeconds: 600 }, at);
    await paidOrder({ status: 'refund_failed', reason: 'late_limit', ageSeconds: 600 }, at);
    const after = await kpi(at);
    expect(after.paidUnfulfilled - base.paidUnfulfilled).toBe(1);
    expect(after.refundFailed - base.refundFailed).toBe(2);
  });
});
