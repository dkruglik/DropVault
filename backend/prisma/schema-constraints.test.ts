import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupFixture } from '../tests/helpers/db-cleanup.js';
import {
  createFixture, createOffer, createReservation, offerData, orderData, T0, type Fixture,
} from '../tests/helpers/fixtures.js';
import { createPrismaClient } from '../src/shared/db/prisma-client.js';

const prisma = createPrismaClient();
let fx: Fixture;
let offerId: string;
let seq = 0;

/**
 * Passes when the statement fails and the failure names the constraint. A list names every
 * constraint that legitimately covers the row; PostgreSQL reports the first one it evaluates.
 */
async function rejectedBy(constraint: string | string[], statement: Promise<unknown>): Promise<void> {
  const error = await statement.then(() => null, (e: unknown) => e);
  expect(error, `expected ${String(constraint)} to reject`).not.toBeNull();
  const text = JSON.stringify(error) + String(error);
  expect([constraint].flat().some((name) => text.includes(name))).toBe(true);
}

const newOrder = async (over: Record<string, unknown> = {}): Promise<unknown> =>
  prisma.order.create({ data: orderData(fx, offerId, await createReservation(prisma, fx, offerId), over) });

beforeAll(async () => {
  fx = await createFixture(prisma, 'sc');
  offerId = await createOffer(prisma, fx);
});
afterAll(async () => {
  await cleanupFixture(prisma, fx);
  await prisma.$disconnect();
});

describe('players', () => {
  it('ck_players_role', () =>
    rejectedBy('ck_players_role', prisma.player.create({ data: { handle: `${fx.prefix}-r`, email: `${fx.prefix}-r@t.local`, displayName: 'r', passwordHash: 'x', role: 'root' } })));
  it('handle and email are unique', async () => {
    const dup = { displayName: 'd', passwordHash: 'x', role: 'player' };
    await rejectedBy('handle', prisma.player.create({ data: { handle: `${fx.prefix}-buyer`, email: `${fx.prefix}-x@t.local`, ...dup } }));
    await rejectedBy('email', prisma.player.create({ data: { handle: `${fx.prefix}-x`, email: `${fx.prefix}-buyer@test.local`, ...dup } }));
  });
});

describe('offers', () => {
  const cases: [string, Record<string, unknown>][] = [
    ['ck_offers_category', { category: 'hat' }],
    ['ck_offers_stock_type', { stockType: 'infinite' }],
    ['ck_offers_price', { priceMinor: 0n }],
    ['ck_offers_limit', { perPlayerLimit: 0 }],
    ['ck_offers_window', { endsAt: T0 }],
    ['ck_offers_total', { totalUnits: 100001 }],
    ['ck_offers_numbered_total', { stockType: 'numbered', totalUnits: 1001 }],
  ];
  it.each(cases)('%s', (name, over) => rejectedBy(name, prisma.offer.create({ data: offerData(fx, over) })));
});

describe('offer_stock', () => {
  const insert = (over: Record<string, number>): Promise<unknown> =>
    prisma.$transaction(async (tx) => {
      const id = await tx.offer.create({ data: offerData(fx, { totalUnits: 10 }) });
      await tx.offerStock.create({ data: { offerId: id.id, totalUnits: 10, available: 10, reserved: 0, sold: 0, ...over } });
    });
  it('ck_stock_nonneg', () => rejectedBy('ck_stock_nonneg', insert({ available: 11, reserved: -1 })));
  it('ck_stock_sum', () => rejectedBy('ck_stock_sum', insert({ available: 9 })));
  it('ck_stock_sum blocks an oversell update', async () => {
    await prisma.offerStock.create({ data: { offerId, totalUnits: 10, available: 10, reserved: 0, sold: 0 } });
    await rejectedBy('ck_stock_sum', prisma.offerStock.update({ where: { offerId }, data: { available: { decrement: 11 }, sold: { increment: 10 } } }));
    await rejectedBy('ck_stock_nonneg', prisma.$executeRaw`UPDATE offer_stock SET available = available - 11, reserved = reserved + 11 WHERE offer_id = ${offerId}::uuid`);
  });
});

describe('units', () => {
  const unit = (over: Record<string, unknown>): Promise<unknown> =>
    prisma.unit.create({ data: { offerId, serial: 1000 + ++seq, status: 'free', ...over } as never });
  it('ck_units_status', () => rejectedBy(['ck_units_status', 'ck_units_link'], unit({ status: 'lost' })));
  it('ck_units_link: free with a reservation', async () =>
    rejectedBy('ck_units_link', unit({ reservationId: await createReservation(prisma, fx, offerId) })));
  it('ck_units_link: reserved without a reservation', () => rejectedBy('ck_units_link', unit({ status: 'reserved' })));
  it('ck_units_link: sold without an order', () => rejectedBy('ck_units_link', unit({ status: 'sold' })));
  it('UNIQUE (offer_id, serial)', async () => {
    await prisma.unit.create({ data: { offerId, serial: 1 } });
    await rejectedBy('uq_units_offer_serial', prisma.unit.create({ data: { offerId, serial: 1 } }));
  });
});

describe('reservations', () => {
  const res = (over: Record<string, unknown>): Promise<unknown> =>
    prisma.reservation.create({ data: { offerId, buyerId: fx.buyerId, beneficiaryId: fx.beneficiaryId, quantity: 1, status: 'active', expiresAt: T0, ...over } });
  it('ck_res_status', () => rejectedBy('ck_res_status', res({ status: 'paid' })));
  it.each([0, 11])('ck_res_qty rejects %i', (q) => rejectedBy('ck_res_qty', res({ quantity: q })));
});

describe('orders', () => {
  const paid = { paidAt: T0 };
  const cases: [string, Record<string, unknown>][] = [
    ['ck_orders_pay', { paymentStatus: 'authorized' }],
    ['ck_orders_amount', { amountMinor: 999n }],
    ['ck_orders_state', { status: 'confirmed', paymentStatus: 'pending' }],
    ['ck_orders_state', { status: 'failed', paymentStatus: 'succeeded', ...paid }],
    ['ck_orders_refund_due', { status: 'refund_pending', paymentStatus: 'succeeded', refundReason: 'admin', ...paid }],
    ['ck_orders_refund_due', { nextRefundAt: T0 }],
    ['ck_orders_paid', { status: 'confirmed', paymentStatus: 'succeeded' }],
    ['ck_orders_paid', { paidAt: T0 }],
    ['ck_orders_refund_reason_set', { status: 'refunded', paymentStatus: 'refunded', ...paid }],
    ['ck_orders_refund_reason_set', { status: 'confirmed', paymentStatus: 'succeeded', refundReason: 'admin', ...paid }],
    ['ck_orders_refund_reason_val', { status: 'refunded', paymentStatus: 'refunded', refundReason: 'bored', ...paid }],
  ];
  it.each(cases)('%s', (name, over) => rejectedBy(name, newOrder(over)));
  it('ck_orders_status', () => rejectedBy(['ck_orders_status', 'ck_orders_state'], newOrder({ status: 'expired' })));
  it('accepts each valid (status, payment_status) pair', async () => {
    const reason = { refundReason: 'admin' };
    await newOrder({ status: 'confirmed', paymentStatus: 'succeeded', ...paid });
    await newOrder({ status: 'refund_failed', paymentStatus: 'succeeded', ...reason, ...paid });
    await newOrder({ status: 'refunded', paymentStatus: 'refunded', ...reason, ...paid });
    await newOrder({ status: 'refund_pending', paymentStatus: 'succeeded', ...reason, ...paid, nextRefundAt: T0 });
    await newOrder({ status: 'failed', paymentStatus: 'failed' });
  });
  it('reservation_id and provider_session_id are unique', async () => {
    const reservationId = await createReservation(prisma, fx, offerId);
    await prisma.order.create({ data: orderData(fx, offerId, reservationId, { providerSessionId: `${fx.prefix}-s` }) });
    await rejectedBy('uq_orders_reservation_id', prisma.order.create({ data: orderData(fx, offerId, reservationId) }));
    await rejectedBy('uq_orders_provider_session_id', newOrder({ providerSessionId: `${fx.prefix}-s` }));
  });
});

describe('webhooks and gifts', () => {
  const setup = async (): Promise<string> => ((await newOrder()) as { id: string }).id;
  it('webhook_events: ck_wh_outcome and provider_event_id UNIQUE', async () => {
    const orderId = await setup();
    const row = { orderId, type: 'payment.succeeded', payload: {} };
    await rejectedBy('ck_wh_outcome', prisma.webhookEvent.create({ data: { ...row, providerEventId: `${fx.prefix}-e0`, outcome: 'weird' } }));
    await prisma.webhookEvent.create({ data: { ...row, providerEventId: `${fx.prefix}-e1` } });
    await rejectedBy('uq_wh_provider_event_id', prisma.webhookEvent.create({ data: { ...row, providerEventId: `${fx.prefix}-e1` } }));
  });
  it('webhook_deliveries: ck_wd_outcome', () =>
    rejectedBy('ck_wd_outcome', prisma.webhookDelivery.create({ data: { providerEventId: `${fx.prefix}-d`, outcome: 'weird' } })));
  it('gift_claims: ck_gift_email, order_id UNIQUE, token_hash UNIQUE', async () => {
    const orderId = await setup();
    const gift = { orderId, recipientId: fx.beneficiaryId };
    await rejectedBy('ck_gift_email', prisma.giftClaim.create({ data: { ...gift, emailStatus: 'lost' } }));
    await prisma.giftClaim.create({ data: { ...gift, tokenHash: `${fx.prefix}-h` } });
    await rejectedBy('uq_gift_order_id', prisma.giftClaim.create({ data: gift }));
    await rejectedBy('uq_gift_token_hash', prisma.giftClaim.create({ data: { orderId: await setup(), recipientId: fx.buyerId, tokenHash: `${fx.prefix}-h` } }));
  });
});
