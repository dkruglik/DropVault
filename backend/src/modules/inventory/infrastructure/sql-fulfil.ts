import type { ReReserveInput, ReReserveResult, ReservationDetail } from '../application/fulfilment-port.js';
import { insertReservation } from './sql-reserve.js';
import type { RawDb } from './raw-db.js';

interface DetailRow {
  id: string; offer_id: string; buyer_id: string; beneficiary_id: string; quantity: number;
  status: ReservationDetail['status']; expires_at: Date;
}

export async function lockReservationDetail(db: RawDb, reservationId: string): Promise<ReservationDetail | null> {
  const rows = await db.$queryRaw<DetailRow[]>`
    SELECT id::text AS id, offer_id::text AS offer_id, buyer_id::text AS buyer_id,
           beneficiary_id::text AS beneficiary_id, quantity, status, expires_at
    FROM reservations WHERE id = ${reservationId}::uuid FOR UPDATE`;
  const row = rows[0];
  if (row === undefined) return null;
  const units = await db.$queryRaw<{ serial: number }[]>`
    SELECT serial FROM units WHERE reservation_id = ${reservationId}::uuid ORDER BY serial`;
  return {
    id: row.id, offerId: row.offer_id, buyerId: row.buyer_id, beneficiaryId: row.beneficiary_id,
    quantity: row.quantity, status: row.status, expiresAt: row.expires_at, serials: units.map((u) => u.serial),
  };
}

/** F5: the conditional confirm; zero rows means a sweeper or cancel won (the caller goes to F6). */
export async function confirmReservation(
  db: RawDb, reservationId: string, orderId: string, now: Date,
): Promise<{ serials: number[] } | null> {
  const held = await db.$queryRaw<{ offer_id: string; quantity: number }[]>`
    UPDATE reservations SET status = 'confirmed'
    WHERE id = ${reservationId}::uuid AND status = 'active' AND expires_at > ${now}::timestamptz
    RETURNING offer_id::text AS offer_id, quantity`;
  const hold = held[0];
  if (hold === undefined) return null;
  await db.$queryRaw`
    SELECT id FROM units WHERE reservation_id = ${reservationId}::uuid ORDER BY offer_id, serial FOR UPDATE`;
  const sold = await db.$queryRaw<{ serial: number }[]>`
    UPDATE units SET status = 'sold', order_id = ${orderId}::uuid
    WHERE reservation_id = ${reservationId}::uuid AND status = 'reserved' RETURNING serial`;
  const moved = await db.$executeRaw`
    UPDATE offer_stock SET reserved = reserved - ${hold.quantity}::int, sold = sold + ${hold.quantity}::int
    WHERE offer_id = ${hold.offer_id}::uuid`;
  if (moved !== 1) throw new Error('confirm touched no stock row');
  return { serials: sold.map((u) => u.serial).sort((a, b) => a - b) };
}

/**
 * SKIP LOCKED: never waits, so it cannot deadlock (D44). Prefers the order's own serials.
 * Trade-off accepted in the plan (F6, F1 step 6): a free unit that a concurrent, still-uncommitted
 * transaction holds is skipped, so this can answer `late_sold_out` (a refund) while `available > 0`.
 * The player is refunded, never charged without a unit; do not turn this into a waiting lock.
 */
async function pickFreeUnits(db: RawDb, input: ReReserveInput): Promise<{ id: number; serial: number }[]> {
  const preferred = [...input.preferredSerials];
  return db.$queryRaw<{ id: number; serial: number }[]>`
    SELECT id, serial FROM units
    WHERE offer_id = ${input.offerId}::uuid AND status = 'free'
    ORDER BY (serial = ANY(${preferred}::int[])) DESC, serial
    LIMIT ${input.quantity}::int FOR UPDATE SKIP LOCKED`;
}

async function moveCounters(db: RawDb, offerId: string, quantity: number): Promise<boolean> {
  const changed = await db.$executeRaw`
    UPDATE offer_stock SET available = available - ${quantity}::int, reserved = reserved + ${quantity}::int
    WHERE offer_id = ${offerId}::uuid AND available >= ${quantity}::int`;
  return changed === 1;
}

export async function tryReReserve(db: RawDb, input: ReReserveInput): Promise<ReReserveResult | null> {
  const newHold = { ...input };
  if (input.stockType === 'pooled') {
    if (!(await moveCounters(db, input.offerId, input.quantity))) return null;
    return { reservationId: await insertReservation(db, newHold), serials: [] };
  }
  const picked = await pickFreeUnits(db, input);
  if (picked.length < input.quantity) return null;
  const reservationId = await insertReservation(db, newHold);
  const ids = picked.map((u) => u.id);
  await db.$executeRaw`
    UPDATE units SET status = 'reserved', reservation_id = ${reservationId}::uuid WHERE id = ANY(${ids}::int[])`;
  // The units were free and are locked, so the counter must cover them: a miss is a broken invariant (500).
  if (!(await moveCounters(db, input.offerId, input.quantity))) throw new Error('re-reserve counter update missed');
  return { reservationId, serials: picked.map((u) => u.serial).sort((a, b) => a - b) };
}
