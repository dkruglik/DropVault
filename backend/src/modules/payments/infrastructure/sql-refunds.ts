import type { RawDb } from './raw-db.js';
import type { ClaimedRefund, RefundStore } from '../application/ports.js';

/** D43 claim: due `refund_pending` rows are leased (`next_refund_at = leaseUntil`), so no second worker picks them. */
export async function claimDue(db: RawDb, now: Date, leaseUntil: Date, limit: number): Promise<ClaimedRefund[]> {
  const rows = await db.$queryRaw<{ id: string; session: string | null; attempts: number }[]>`
    WITH due AS (
      SELECT id FROM orders WHERE status = 'refund_pending' AND next_refund_at <= ${now}::timestamptz
      ORDER BY next_refund_at LIMIT ${limit}::int FOR UPDATE SKIP LOCKED)
    UPDATE orders o SET next_refund_at = ${leaseUntil}::timestamptz, updated_at = ${now}::timestamptz
    FROM due WHERE o.id = due.id
    RETURNING o.id::text AS id, o.provider_session_id AS session, o.refund_attempts AS attempts`;
  return rows.map((r) => ({ orderId: r.id, sessionId: r.session, attempts: r.attempts }));
}

export async function markRefunded(db: RawDb, orderId: string, now: Date): Promise<void> {
  await db.$executeRaw`
    UPDATE orders SET status = 'refunded', payment_status = 'refunded', next_refund_at = NULL,
      refunded_at = ${now}::timestamptz, updated_at = ${now}::timestamptz
    WHERE id = ${orderId}::uuid AND status = 'refund_pending'`;
}

export async function recordFailure(
  db: RawDb, orderId: string, attempts: number, nextAt: Date | null, now: Date,
): Promise<void> {
  if (nextAt === null) {
    await db.$executeRaw`
      UPDATE orders SET status = 'refund_failed', refund_attempts = ${attempts}::int, next_refund_at = NULL,
        updated_at = ${now}::timestamptz
      WHERE id = ${orderId}::uuid AND status = 'refund_pending'`;
    return;
  }
  await db.$executeRaw`
    UPDATE orders SET refund_attempts = ${attempts}::int, next_refund_at = ${nextAt}::timestamptz,
      updated_at = ${now}::timestamptz
    WHERE id = ${orderId}::uuid AND status = 'refund_pending'`;
}

export class PrismaRefundStore implements RefundStore {
  constructor(private readonly db: RawDb) {}

  claimDue: RefundStore['claimDue'] = (now, lease, limit) => claimDue(this.db, now, lease, limit);
  markRefunded: RefundStore['markRefunded'] = (id, now) => markRefunded(this.db, id, now);
  recordFailure: RefundStore['recordFailure'] = (id, a, next, now) => recordFailure(this.db, id, a, next, now);
}
