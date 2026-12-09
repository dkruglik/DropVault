import type { ExpiredFilter, LockedReservation } from '../application/ports.js';
import type { RawDb } from './raw-db.js';

export async function lockReservation(db: RawDb, reservationId: string): Promise<LockedReservation | null> {
  const rows = await db.$queryRaw<{ id: string; offer_id: string; buyer_id: string; status: LockedReservation['status'] }[]>`
    SELECT id::text AS id, offer_id::text AS offer_id, buyer_id::text AS buyer_id, status
    FROM reservations WHERE id = ${reservationId}::uuid FOR UPDATE`;
  const row = rows[0];
  return row === undefined ? null : { id: row.id, offerId: row.offer_id, buyerId: row.buyer_id, status: row.status };
}

/** F3 step 1: due active holds, oldest first, rows another transaction holds are skipped. */
export async function claimExpired(db: RawDb, filter: ExpiredFilter): Promise<string[]> {
  const { now, limit, offerId } = filter;
  const rows =
    offerId === undefined
      ? await db.$queryRaw<{ id: string }[]>`
          SELECT id::text AS id FROM reservations
          WHERE status = 'active' AND expires_at <= ${now}::timestamptz
          ORDER BY expires_at LIMIT ${limit}::int FOR UPDATE SKIP LOCKED`
      : await db.$queryRaw<{ id: string }[]>`
          SELECT id::text AS id FROM reservations
          WHERE status = 'active' AND expires_at <= ${now}::timestamptz AND offer_id = ${offerId}::uuid
          ORDER BY expires_at LIMIT ${limit}::int FOR UPDATE SKIP LOCKED`;
  return rows.map((r) => r.id);
}

/**
 * Releases locked active reservations (F2, F3). Lock order D44: the reservations are already
 * locked; all their units are locked in one statement ordered by (offer_id, serial); then the
 * counters, one UPDATE per offer in offer_id order; then the reservation status.
 */
export async function releaseReservations(
  db: RawDb, ids: readonly string[], status: 'released' | 'expired', now: Date,
): Promise<void> {
  const list = [...ids];
  // Already locked by this transaction (F2 lockReservation, F3 claimExpired), so FOR UPDATE waits for
  // nothing and keeps D44 (reservation locks come first); ORDER BY id makes any re-lock deterministic.
  const held = await db.$queryRaw<{ offer_id: string; quantity: number }[]>`
    SELECT offer_id::text AS offer_id, quantity FROM reservations
    WHERE id = ANY(${list}::uuid[]) AND status = 'active'
    ORDER BY id FOR UPDATE`;
  await db.$queryRaw`
    SELECT id FROM units WHERE reservation_id = ANY(${list}::uuid[])
    ORDER BY offer_id, serial FOR UPDATE`;
  await db.$executeRaw`
    UPDATE units SET status = 'free', reservation_id = NULL
    WHERE reservation_id = ANY(${list}::uuid[]) AND status = 'reserved'`;
  for (const [offerId, quantity] of sumPerOffer(held)) {
    await db.$executeRaw`
      UPDATE offer_stock SET available = available + ${quantity}::int, reserved = reserved - ${quantity}::int
      WHERE offer_id = ${offerId}::uuid`;
  }
  await db.$executeRaw`
    UPDATE reservations SET status = ${status}, released_at = ${now}::timestamptz
    WHERE id = ANY(${list}::uuid[]) AND status = 'active'`;
}

function sumPerOffer(rows: readonly { offer_id: string; quantity: number }[]): [string, number][] {
  const sums = new Map<string, number>();
  for (const r of rows) sums.set(r.offer_id, (sums.get(r.offer_id) ?? 0) + r.quantity);
  return [...sums].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}
