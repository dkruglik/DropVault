import { OFFER_ID } from '../../../test/fakeApi';

export const ADMIN = { id: '33333333-3333-4333-8333-333333333333', handle: 'root', displayName: 'Root', role: 'admin' as const };
export const ORDER_ID = '55555555-5555-4555-8555-555555555555';

/** An `AdminDrop` body; override fields per case. */
export function adminDrop(overrides: Record<string, unknown> = {}) {
  return {
    id: OFFER_ID,
    gameId: 1,
    gameName: 'Astro Quest',
    title: 'Gold Pack',
    category: 'currency_pack',
    stockType: 'pooled',
    priceMinor: 1999,
    currency: 'USD',
    totalUnits: 10,
    perPlayerLimit: 3,
    opensAt: '2026-12-09T11:00:00.000Z',
    endsAt: '2026-12-09T18:00:00.000Z',
    paused: false,
    state: 'live',
    available: 10,
    reserved: 0,
    sold: 0,
    ...overrides,
  };
}

export function dropsBody(drops: unknown[], total = drops.length, page = 1) {
  return { drops, page, pageSize: 20, total, serverNow: '2026-12-09T12:00:00.000Z' };
}

/** An `AdminOrder` body; override fields per case. */
export function adminOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: ORDER_ID,
    offerId: OFFER_ID,
    offerTitle: 'Gold Pack',
    buyerHandle: 'alice',
    beneficiaryHandle: 'alice',
    quantity: 2,
    serials: [],
    amountMinor: 3998,
    currency: 'USD',
    status: 'confirmed',
    paymentStatus: 'succeeded',
    refundReason: null,
    refundAttempts: 0,
    createdAt: '2026-12-09T12:00:00.000Z',
    paidAt: '2026-12-09T12:01:00.000Z',
    confirmedAt: '2026-12-09T12:01:01.000Z',
    refundedAt: null,
    ...overrides,
  };
}

export function ordersBody(orders: unknown[], total = orders.length, page = 1) {
  return { orders, page, pageSize: 20, total, serverNow: '2026-12-09T12:00:00.000Z' };
}

export const DELIVERIES = [
  { providerEventId: 'evt_1', receivedAt: '2026-12-09T12:01:00.000Z', outcome: 'applied' },
  { providerEventId: 'evt_1', receivedAt: '2026-12-09T12:01:05.000Z', outcome: 'duplicate' },
  { providerEventId: 'evt_1', receivedAt: '2026-12-09T12:01:09.000Z', outcome: 'duplicate' },
];

export function orderDetailBody(overrides: Record<string, unknown> = {}) {
  return { order: { ...adminOrder(overrides), deliveries: DELIVERIES } };
}
