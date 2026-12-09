import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createNumberedOffer, createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { readStock, T_OPEN } from '../../../../tests/helpers/inventory.js';
import { deliver, type Placed } from '../../../../tests/helpers/payments.js';
import { paymentsEnv, type PaymentsEnv } from '../../../../tests/helpers/payments-env.js';
import { createPaymentsModule } from '../index.js';

let env: PaymentsEnv;
beforeAll(async () => { env = await paymentsEnv('late'); }, 60_000);
beforeEach(() => env.clock.set(T_OPEN));
afterAll(() => env.close());

const HOLD_MS = 7 * 60_000;
const pastHold = (): void => env.clock.advance(HOLD_MS + 60_000);
const pay = (p: Placed) => deliver(env.app, env.clock, { type: 'succeeded', sessionId: p.sessionId, orderId: p.orderId });
const order = (p: Placed) => env.prisma.order.findUniqueOrThrow({ where: { id: p.orderId } });
const ben = (offerId: string, quantity: number, serials?: number[]) =>
  env.app.inventory.reserve.reserve({ buyerId: env.fx.beneficiaryId, offerId, quantity, ...(serials === undefined ? {} : { serials }) });
const outcomeOf = async (p: Placed): Promise<string | null> =>
  (await env.prisma.webhookEvent.findFirstOrThrow({ where: { orderId: p.orderId } })).outcome;

describe('late payment, pooled (F6)', () => {
  it('fulfils when the counter has stock: confirmed, receipt, counters exact', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const p = await env.place(offerId);
    pastHold();
    expect((await pay(p)).statusCode).toBe(200);
    expect(await order(p)).toMatchObject({ status: 'confirmed', paymentStatus: 'succeeded', refundReason: null });
    expect(await outcomeOf(p)).toBe('late_fulfilled');
    expect(await readStock(env.prisma, offerId)).toEqual({ total: 5, available: 3, reserved: 0, sold: 2 });
    expect(await env.prisma.receipt.count({ where: { orderId: p.orderId } })).toBe(1);
    const reservations = await env.prisma.reservation.findMany({ where: { offerId }, orderBy: { createdAt: 'asc' } });
    expect(reservations.map((r) => r.status)).toEqual(['expired', 'confirmed']);
    expect((await order(p)).reservationId).toBe(reservations[1]?.id);
  });

  it('refunds with late_sold_out when available = 0, leaving the other player\'s hold alone', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 2 });
    const p = await env.place(offerId);
    pastHold();
    await ben(offerId, 2);
    await pay(p);
    expect(await order(p)).toMatchObject({
      status: 'refund_pending', paymentStatus: 'succeeded', refundReason: 'late_sold_out', refundAttempts: 0,
      nextRefundAt: env.clock.now(),
    });
    expect(await outcomeOf(p)).toBe('late_refunded');
    expect(await readStock(env.prisma, offerId)).toEqual({ total: 2, available: 0, reserved: 2, sold: 0 });
  });

  it('refunds with late_limit and leaves the counters unchanged (the new hold counts, D26)', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 10, perPlayerLimit: 2 });
    const p = await env.place(offerId);
    pastHold();
    await env.app.inventory.reserve.reserve({ buyerId: env.fx.buyerId, offerId, quantity: 2 });
    const before = await readStock(env.prisma, offerId);
    await pay(p);
    expect(await order(p)).toMatchObject({ status: 'refund_pending', refundReason: 'late_limit' });
    expect(await readStock(env.prisma, offerId)).toEqual(before);
  });
});

describe('late payment, pooled, refusals (F6)', () => {
  it('refunds with late_ended once the drop is over, even though stock is free', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5, endsAt: new Date(T_OPEN.getTime() + 10 * 60_000) });
    const p = await env.place(offerId);
    env.clock.advance(11 * 60_000);
    await pay(p);
    expect(await order(p)).toMatchObject({ status: 'refund_pending', refundReason: 'late_ended' });
    expect(await readStock(env.prisma, offerId)).toEqual({ total: 5, available: 5, reserved: 0, sold: 0 });
  });

  it('expires an old hold that is still active past expires_at in step 1, then fulfils with exact counters', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const p = await env.place(offerId);
    pastHold();
    // No lazy expiry (step 1a), so the old hold is still `active` when F6 starts.
    const module = createPaymentsModule({
      prisma: env.prisma, clock: env.clock, holdMinutes: 7, provider: env.provider, expiry: { forOfferAll: () => Promise.resolve() },
      webhook: { secret: 'x'.repeat(32), toleranceSeconds: 300 }, refundLeaseMs: 30_000, log: env.app.log, kickRefunds: () => undefined,
    });
    const outcome = await module.webhook.process({
      providerEventId: `evt_${p.sessionId}_succeeded`, type: 'succeeded', sessionId: p.sessionId, orderId: p.orderId, payload: {}, amountMinor: 1000, currency: 'USD',
    });
    expect(outcome).toBe('late_fulfilled');
    expect(await readStock(env.prisma, offerId)).toEqual({ total: 5, available: 3, reserved: 0, sold: 2 });
    const statuses = (await env.prisma.reservation.findMany({ where: { offerId }, orderBy: { createdAt: 'asc' } })).map((r) => r.status);
    expect(statuses).toEqual(['expired', 'confirmed']);
  });
});

describe('late payment, pooled, other holds and cancel (F6)', () => {
  it('releases other players\' expired-but-unswept holds in step 1a and uses their stock', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 4 });
    const p = await env.place(offerId);
    await ben(offerId, 2);
    expect(await readStock(env.prisma, offerId)).toMatchObject({ available: 0, reserved: 4 });
    pastHold();
    await pay(p);
    expect(await order(p)).toMatchObject({ status: 'confirmed' });
    expect(await readStock(env.prisma, offerId)).toEqual({ total: 4, available: 2, reserved: 0, sold: 2 });
  });

  it('fulfils a gift: the claim row for the recipient is created', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const p = await env.place(offerId, { gift: true });
    pastHold();
    await pay(p);
    const claim = await env.prisma.giftClaim.findUniqueOrThrow({ where: { orderId: p.orderId } });
    expect(claim).toMatchObject({ recipientId: env.fx.beneficiaryId, emailStatus: 'pending', claimedAt: null });
  });

  it('fulfils after the player cancelled the hold, or refunds when it is sold out meanwhile', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 2 });
    const a = await env.place(offerId);
    await env.app.inventory.cancel.cancel(a.reservationId, env.fx.buyerId);
    await pay(a);
    expect(await order(a)).toMatchObject({ status: 'confirmed' });
    const soldOut = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 2 });
    const b = await env.place(soldOut);
    await env.app.inventory.cancel.cancel(b.reservationId, env.fx.buyerId);
    await ben(soldOut, 2);
    await pay(b);
    expect(await order(b)).toMatchObject({ status: 'refund_pending', refundReason: 'late_sold_out' });
  });
});

describe('late payment, numbered (F6)', () => {
  it('fulfils with the same serials when free: a new confirmed reservation, the order repointed, the old row stays expired', async () => {
    const offerId = await createNumberedOffer(env.prisma, env.fx, 5);
    const p = await env.place(offerId, { serials: [2, 3] });
    pastHold();
    await pay(p);
    expect((await order(p)).serials).toEqual([2, 3]);
    expect(await env.prisma.unit.findMany({ where: { offerId, status: 'sold' }, orderBy: { serial: 'asc' } }))
      .toMatchObject([{ serial: 2, orderId: p.orderId }, { serial: 3, orderId: p.orderId }]);
    const rows = await env.prisma.reservation.findMany({ where: { offerId }, orderBy: { createdAt: 'asc' } });
    expect(rows.map((r) => r.status)).toEqual(['expired', 'confirmed']);
    expect((await order(p)).reservationId).toBe(rows[1]?.id);
    expect(await readStock(env.prisma, offerId)).toMatchObject({ available: 3, reserved: 0, sold: 2 });
  });

  it('fulfils with other serials when one was taken, and the order and receipt show the new serial', async () => {
    const offerId = await createNumberedOffer(env.prisma, env.fx, 5);
    const p = await env.place(offerId, { serials: [2, 3] });
    pastHold();
    await ben(offerId, 1, [2]);
    await pay(p);
    expect((await order(p)).serials).toEqual([1, 3]);
    expect((await env.prisma.unit.findMany({ where: { orderId: p.orderId }, orderBy: { serial: 'asc' } })).map((u) => u.serial)).toEqual([1, 3]);
    expect(await env.prisma.receipt.count({ where: { orderId: p.orderId } })).toBe(1);
    await readStock(env.prisma, offerId);
  });

  it('refunds with late_sold_out when no unit is free', async () => {
    const offerId = await createNumberedOffer(env.prisma, env.fx, 2);
    const p = await env.place(offerId, { serials: [1, 2] });
    pastHold();
    await ben(offerId, 2, [1, 2]);
    await pay(p);
    expect(await order(p)).toMatchObject({ status: 'refund_pending', refundReason: 'late_sold_out' });
    expect(await readStock(env.prisma, offerId)).toMatchObject({ available: 0, reserved: 2, sold: 0 });
  });

  it('takes the next free serial while another transaction holds the lowest free one (never waits)', async () => {
    const offerId = await createNumberedOffer(env.prisma, env.fx, 5);
    const p = await env.place(offerId, { serials: [2, 3] });
    pastHold();
    await env.app.inventory.expiry.forOfferAll(offerId);
    await env.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM units WHERE offer_id = ${offerId}::uuid AND serial = 2 FOR UPDATE`;
      expect((await pay(p)).statusCode).toBe(200);
    });
    expect((await order(p)).serials).toEqual([1, 3]);
  });
});
