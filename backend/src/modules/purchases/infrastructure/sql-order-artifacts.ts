import { newReceiptId } from '../domain/receipt-id.js';
import type { RawDb } from './raw-db.js';

/**
 * The purchases module owns `receipts` and `gift_claims`; payments calls this inside the confirm
 * transaction (F5 step 4 / F6): the receipt (128-bit id, D33) and, for a gift, the pending claim row.
 */
export async function issueReceiptAndGift(db: RawDb, orderId: string, now: Date): Promise<void> {
  await db.$executeRaw`
    INSERT INTO receipts (id, order_id, issued_at) VALUES (${newReceiptId()}, ${orderId}::uuid, ${now}::timestamptz)
    ON CONFLICT (order_id) DO NOTHING`;
  await db.$executeRaw`
    INSERT INTO gift_claims (order_id, recipient_id, email_status, next_attempt_at)
    SELECT id, beneficiary_id, 'pending', ${now}::timestamptz FROM orders
    WHERE id = ${orderId}::uuid AND beneficiary_id <> buyer_id
    ON CONFLICT (order_id) DO NOTHING`;
}

/** F8: a refund revokes the gift link: an emailed link answers 410 REVOKED, an unsent one is never sent. */
export async function revokeGiftForOrder(db: RawDb, orderId: string, now: Date): Promise<void> {
  await db.$executeRaw`
    UPDATE gift_claims SET revoked_at = ${now}::timestamptz,
      email_status = CASE WHEN email_status = 'pending' THEN 'dead' ELSE email_status END
    WHERE order_id = ${orderId}::uuid AND revoked_at IS NULL`;
}
