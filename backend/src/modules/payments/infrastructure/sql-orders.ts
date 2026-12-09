import { randomBytes } from 'node:crypto';
import type { OrderStatus, RefundReason } from '@dropvault/shared';
import type { RawDb } from './raw-db.js';
import type { ConfirmedOrder, OrderRef, OrderRow } from '../application/ports.js';

interface Row {
  id: string; reservation_id: string; buyer_id: string; beneficiary_id: string; offer_id: string; quantity: number;
  status: OrderStatus; amount_minor: bigint; currency: string; serials: number[] | null; provider_session_id: string | null;
}

/** A guarded UPDATE that matched no row means the lock-then-decide invariant broke: fail the transaction (500, rolled back). */
function expectOneRow(changed: number, what: string): void {
  if (changed !== 1) throw new Error(`order state invariant violated in ${what}`);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toOrder(row: Row): OrderRow {
  return {
    id: row.id, reservationId: row.reservation_id, buyerId: row.buyer_id, beneficiaryId: row.beneficiary_id,
    offerId: row.offer_id, quantity: row.quantity, status: row.status, amountMinor: Number(row.amount_minor),
    currency: row.currency, serials: row.serials ?? [], providerSessionId: row.provider_session_id,
  };
}

/** F5 step 2: by `metadata.order_id` (when it is a uuid), falling back to the provider session id; locks the row. */
export async function lockOrder(db: RawDb, ref: OrderRef): Promise<OrderRow | null> {
  if (ref.orderId !== null && UUID.test(ref.orderId)) {
    const byId = await db.$queryRaw<Row[]>`
      SELECT id::text AS id, reservation_id::text AS reservation_id, buyer_id::text AS buyer_id,
             beneficiary_id::text AS beneficiary_id, offer_id::text AS offer_id, quantity, status, amount_minor,
             currency, serials, provider_session_id
      FROM orders WHERE id = ${ref.orderId}::uuid FOR UPDATE`;
    if (byId[0] !== undefined) return toOrder(byId[0]);
  }
  const bySession = await db.$queryRaw<Row[]>`
    SELECT id::text AS id, reservation_id::text AS reservation_id, buyer_id::text AS buyer_id,
           beneficiary_id::text AS beneficiary_id, offer_id::text AS offer_id, quantity, status, amount_minor,
           currency, serials, provider_session_id
    FROM orders WHERE provider_session_id = ${ref.sessionId} FOR UPDATE`;
  return bySession[0] === undefined ? null : toOrder(bySession[0]);
}

export async function findOrderByReservation(db: RawDb, reservationId: string): Promise<OrderRow | null> {
  const rows = await db.$queryRaw<Row[]>`
    SELECT id::text AS id, reservation_id::text AS reservation_id, buyer_id::text AS buyer_id,
           beneficiary_id::text AS beneficiary_id, offer_id::text AS offer_id, quantity, status, amount_minor,
           currency, serials, provider_session_id
    FROM orders WHERE reservation_id = ${reservationId}::uuid`;
  return rows[0] === undefined ? null : toOrder(rows[0]);
}

/** F4 step 1: the price is copied from the offer (D27); a repeated call keeps the first row. */
export async function ensureOrder(
  db: RawDb, r: { id: string; quantity: number; serials: readonly number[] },
): Promise<OrderRow> {
  const serials = [...r.serials];
  await db.$executeRaw`
    INSERT INTO orders (reservation_id, buyer_id, beneficiary_id, offer_id, quantity, unit_price_minor, amount_minor,
                        currency, status, payment_status, serials)
    SELECT res.id, res.buyer_id, res.beneficiary_id, res.offer_id, res.quantity, o.price_minor,
           o.price_minor * res.quantity, o.currency, 'pending_payment', 'pending', ${serials}::int[]
    FROM reservations res JOIN offers o ON o.id = res.offer_id
    WHERE res.id = ${r.id}::uuid
    ON CONFLICT (reservation_id) DO NOTHING`;
  const order = await findOrderByReservation(db, r.id);
  if (order === null) throw new Error('order insert produced no row');
  return order;
}

export async function markFailed(db: RawDb, orderId: string, now: Date): Promise<void> {
  const changed = await db.$executeRaw`
    UPDATE orders SET status = 'failed', payment_status = 'failed', updated_at = ${now}::timestamptz
    WHERE id = ${orderId}::uuid AND status = 'pending_payment'`;
  expectOneRow(changed, 'markFailed');
}

/** F5 step 4 / F6: the order, its receipt (128-bit id, D33) and, for a gift, the pending claim row. */
export async function markConfirmed(db: RawDb, orderId: string, c: ConfirmedOrder, now: Date): Promise<void> {
  let changed: number;
  if (c.repoint === undefined) {
    changed = await db.$executeRaw`
      UPDATE orders SET status = 'confirmed', payment_status = 'succeeded', paid_at = ${now}::timestamptz,
        confirmed_at = ${now}::timestamptz, updated_at = ${now}::timestamptz,
        provider_session_id = COALESCE(provider_session_id, ${c.sessionId})
      WHERE id = ${orderId}::uuid AND status IN ('pending_payment', 'failed')`;
  } else {
    const serials = [...c.repoint.serials];
    changed = await db.$executeRaw`
      UPDATE orders SET status = 'confirmed', payment_status = 'succeeded', paid_at = ${now}::timestamptz,
        confirmed_at = ${now}::timestamptz, updated_at = ${now}::timestamptz,
        provider_session_id = COALESCE(provider_session_id, ${c.sessionId}),
        reservation_id = ${c.repoint.reservationId}::uuid, serials = ${serials}::int[]
      WHERE id = ${orderId}::uuid AND status IN ('pending_payment', 'failed')`;
  }
  expectOneRow(changed, 'markConfirmed');
  const receiptId = randomBytes(16).toString('base64url');
  await db.$executeRaw`
    INSERT INTO receipts (id, order_id, issued_at) VALUES (${receiptId}, ${orderId}::uuid, ${now}::timestamptz)
    ON CONFLICT (order_id) DO NOTHING`;
  await db.$executeRaw`
    INSERT INTO gift_claims (order_id, recipient_id, email_status, next_attempt_at)
    SELECT id, beneficiary_id, 'pending', ${now}::timestamptz FROM orders
    WHERE id = ${orderId}::uuid AND beneficiary_id <> buyer_id
    ON CONFLICT (order_id) DO NOTHING`;
}

export async function markRefundPending(
  db: RawDb, orderId: string, reason: RefundReason, sessionId: string, now: Date,
): Promise<void> {
  const changed = await db.$executeRaw`
    UPDATE orders SET status = 'refund_pending', payment_status = 'succeeded', paid_at = ${now}::timestamptz,
      refund_reason = ${reason}, next_refund_at = ${now}::timestamptz, refund_attempts = 0,
      provider_session_id = COALESCE(provider_session_id, ${sessionId}), updated_at = ${now}::timestamptz
    WHERE id = ${orderId}::uuid AND status IN ('pending_payment', 'failed')`;
  expectOneRow(changed, 'markRefundPending');
}
