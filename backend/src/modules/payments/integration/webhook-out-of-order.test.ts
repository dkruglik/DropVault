import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { readStock, T_OPEN } from '../../../../tests/helpers/inventory.js';
import { deliver, type EventType, type Placed } from '../../../../tests/helpers/payments.js';
import { paymentsEnv, type PaymentsEnv } from '../../../../tests/helpers/payments-env.js';

let env: PaymentsEnv;
beforeAll(async () => { env = await paymentsEnv('whooo'); }, 60_000);
beforeEach(() => env.clock.set(T_OPEN));
afterAll(() => env.close());

const send = (p: Placed, type: EventType) => deliver(env.app, env.clock, { type, sessionId: p.sessionId, orderId: p.orderId });
const order = (p: Placed) => env.prisma.order.findUniqueOrThrow({ where: { id: p.orderId } });
const outcomes = async (p: Placed): Promise<string[]> =>
  (await env.prisma.webhookDelivery.findMany({ where: { orderId: p.orderId }, orderBy: { id: 'asc' } })).map((d) => d.outcome);

describe('webhook order of arrival (REQ-19, money-in always wins)', () => {
  it('succeeded then failed: the confirmation stands and the failure is ignored_terminal', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const p = await env.place(offerId);
    await send(p, 'succeeded');
    await send(p, 'failed');
    expect(await order(p)).toMatchObject({ status: 'confirmed', paymentStatus: 'succeeded' });
    expect(await outcomes(p)).toEqual(['applied', 'ignored_terminal']);
    expect(await readStock(env.prisma, offerId)).toMatchObject({ available: 3, reserved: 0, sold: 2 });
  });

  it('failed releases the active hold at once (D31) and a second failed is ignored_terminal', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const p = await env.place(offerId);
    await send(p, 'failed');
    expect(await order(p)).toMatchObject({ status: 'failed', paymentStatus: 'failed', paidAt: null });
    expect(await env.prisma.reservation.findUniqueOrThrow({ where: { id: p.reservationId } })).toMatchObject({ status: 'released' });
    expect(await readStock(env.prisma, offerId)).toMatchObject({ available: 5, reserved: 0 });
    await deliver(env.app, env.clock, { type: 'failed', sessionId: p.sessionId, orderId: p.orderId, eventId: 'other-failed-id' });
    expect(await outcomes(p)).toEqual(['applied', 'ignored_terminal']);
  });
});

describe('webhook order of arrival, failed then succeeded', () => {
  it('failed then succeeded (captured money) goes through F6 and is fulfilled while stock is free', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const p = await env.place(offerId);
    await send(p, 'failed');
    await send(p, 'succeeded');
    expect(await order(p)).toMatchObject({ status: 'confirmed', paymentStatus: 'succeeded' });
    expect(await outcomes(p)).toEqual(['applied', 'late_fulfilled']);
    expect(await readStock(env.prisma, offerId)).toMatchObject({ available: 3, reserved: 0, sold: 2 });
  });

  it('failed then succeeded is refunded when the stock went to someone else', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 2 });
    const p = await env.place(offerId);
    await send(p, 'failed');
    await env.app.inventory.reserve.reserve({ buyerId: env.fx.beneficiaryId, offerId, quantity: 2 });
    await send(p, 'succeeded');
    expect(await order(p)).toMatchObject({ status: 'refund_pending', paymentStatus: 'succeeded', refundReason: 'late_sold_out' });
    expect(await outcomes(p)).toEqual(['applied', 'late_refunded']);
  });

  it('events for a confirmed or refund-pending order are absorbed whatever their type', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 2 });
    const p = await env.place(offerId);
    env.clock.advance(8 * 60_000);
    await env.app.inventory.reserve.reserve({ buyerId: env.fx.beneficiaryId, offerId, quantity: 2 });
    await send(p, 'succeeded');
    expect((await order(p)).status).toBe('refund_pending');
    await deliver(env.app, env.clock, { type: 'succeeded', sessionId: p.sessionId, orderId: p.orderId, eventId: 'again-1' });
    await send(p, 'failed');
    expect(await outcomes(p)).toEqual(['late_refunded', 'ignored_terminal', 'ignored_terminal']);
    expect((await order(p)).status).toBe('refund_pending');
  });
});

describe('failed on an expired hold the sweeper has not reached (D39)', () => {
  it('releases it as expired, so the order shows Expired rather than Cancelled', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const p = await env.place(offerId);
    env.clock.advance(8 * 60_000);
    await send(p, 'failed');
    expect(await env.prisma.reservation.findUniqueOrThrow({ where: { id: p.reservationId } })).toMatchObject({ status: 'expired' });
    expect(await order(p)).toMatchObject({ status: 'failed' });
    expect(await readStock(env.prisma, offerId)).toMatchObject({ available: 5, reserved: 0 });
  });
});
