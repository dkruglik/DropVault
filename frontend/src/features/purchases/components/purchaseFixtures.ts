import { OFFER_ID } from '../../../test/fakeApi';

export const RECEIPT_ID = 'AbCdEfGhIjKlMnOpQrStUv';
export const TOKEN = 'T'.repeat(43);

/** A purchase body matching `PurchaseSchema`; override fields per case. */
export function purchase(overrides: Record<string, unknown> = {}) {
  return {
    orderId: '44444444-4444-4444-8444-444444444444',
    offerId: OFFER_ID,
    offerTitle: 'Gold Pack',
    gameName: 'Astro Quest',
    quantity: 1,
    serials: [],
    amountMinor: 1999,
    currency: 'USD',
    status: 'confirmed',
    refundReason: null,
    receiptId: RECEIPT_ID,
    createdAt: '2026-12-09T12:00:00.000Z',
    confirmedAt: '2026-12-09T12:01:00.000Z',
    buyerHandle: 'alice',
    beneficiaryHandle: 'alice',
    direction: 'own',
    giftClaim: null,
    ...overrides,
  };
}
