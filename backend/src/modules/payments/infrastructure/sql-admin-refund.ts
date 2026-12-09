import type { RawDb } from './raw-db.js';

/** F8 Refund / Retry refund. The unit of a refunded order stays `sold` and quota frees by D26 (D23). */
export async function startAdminRefund(
  db: RawDb, orderId: string, from: 'confirmed' | 'refund_failed', actorId: string, now: Date,
): Promise<void> {
  if (from === 'confirmed') {
    await db.$executeRaw`
      UPDATE orders SET status = 'refund_pending', refund_reason = 'admin', next_refund_at = ${now}::timestamptz,
        refund_attempts = 0, updated_at = ${now}::timestamptz
      WHERE id = ${orderId}::uuid AND status = 'confirmed'`;
    // An emailed link then answers 410 REVOKED, and an unsent one is never sent.
    await db.$executeRaw`
      UPDATE gift_claims SET revoked_at = ${now}::timestamptz,
        email_status = CASE WHEN email_status = 'pending' THEN 'dead' ELSE email_status END
      WHERE order_id = ${orderId}::uuid AND revoked_at IS NULL`;
  } else {
    await db.$executeRaw`
      UPDATE orders SET status = 'refund_pending', next_refund_at = ${now}::timestamptz, refund_attempts = 0,
        updated_at = ${now}::timestamptz
      WHERE id = ${orderId}::uuid AND status = 'refund_failed'`;
  }
  const action = from === 'confirmed' ? 'order.refund' : 'order.refund_retry';
  await db.$executeRaw`
    INSERT INTO audit_log (actor_id, action, target_type, target_id, at)
    VALUES (${actorId}::uuid, ${action}, 'order', ${orderId}, ${now}::timestamptz)`;
}
