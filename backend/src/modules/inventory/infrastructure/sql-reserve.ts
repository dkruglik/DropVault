import type { OfferForReserve, NewReservation } from '../application/ports.js';
import type { RawDb } from './raw-db.js';

interface OfferRow {
  readonly id: string;
  readonly stock_type: 'pooled' | 'numbered';
  readonly total_units: number;
  readonly per_player_limit: number;
  readonly opens_at: Date;
  readonly ends_at: Date;
  readonly paused_at: Date | null;
}

export async function findOffer(db: RawDb, offerId: string): Promise<OfferForReserve | null> {
  const rows = await db.$queryRaw<OfferRow[]>`
    SELECT id::text AS id, stock_type, total_units, per_player_limit, opens_at, ends_at, paused_at
    FROM offers WHERE id = ${offerId}::uuid`;
  const row = rows[0];
  if (row === undefined) return null;
  return {
    id: row.id, stockType: row.stock_type, totalUnits: row.total_units, perPlayerLimit: row.per_player_limit,
    opensAt: row.opens_at, endsAt: row.ends_at, paused: row.paused_at !== null,
  };
}

export async function lockQuota(db: RawDb, playerId: string, offerId: string): Promise<void> {
  await db.$executeRaw`
    INSERT INTO player_offer_quota (player_id, offer_id) VALUES (${playerId}::uuid, ${offerId}::uuid)
    ON CONFLICT DO NOTHING`;
  await db.$queryRaw`
    SELECT 1 FROM player_offer_quota
    WHERE player_id = ${playerId}::uuid AND offer_id = ${offerId}::uuid FOR UPDATE`;
}

/** One statement, so both sums read the same snapshot (F1 step 4, D26). */
export async function countUsed(db: RawDb, playerId: string, offerId: string, now: Date): Promise<number> {
  const rows = await db.$queryRaw<{ used: number }[]>`
    SELECT (
      (SELECT COALESCE(SUM(quantity), 0) FROM reservations
        WHERE beneficiary_id = ${playerId}::uuid AND offer_id = ${offerId}::uuid
          AND status = 'active' AND expires_at > ${now}::timestamptz)
      + (SELECT COALESCE(SUM(quantity), 0) FROM orders
          WHERE beneficiary_id = ${playerId}::uuid AND offer_id = ${offerId}::uuid AND status = 'confirmed')
    )::int AS used`;
  return rows[0]?.used ?? 0;
}

export async function insertReservation(db: RawDb, r: NewReservation): Promise<string> {
  const rows = await db.$queryRaw<{ id: string }[]>`
    INSERT INTO reservations (offer_id, buyer_id, beneficiary_id, quantity, status, expires_at)
    VALUES (${r.offerId}::uuid, ${r.buyerId}::uuid, ${r.beneficiaryId}::uuid, ${r.quantity}::int, 'active',
            ${r.expiresAt}::timestamptz)
    RETURNING id::text AS id`;
  const row = rows[0];
  if (row === undefined) throw new Error('reservation insert returned no row');
  return row.id;
}

/** F1 step 5: the atomic conditional counter UPDATE; the window and pause checks are repeated in SQL. */
export async function moveToReserved(db: RawDb, offerId: string, quantity: number, now: Date): Promise<boolean> {
  const changed = await db.$executeRaw`
    UPDATE offer_stock s
    SET available = s.available - ${quantity}::int, reserved = s.reserved + ${quantity}::int
    FROM offers o
    WHERE o.id = s.offer_id AND s.offer_id = ${offerId}::uuid AND s.available >= ${quantity}::int
      AND o.opens_at <= ${now}::timestamptz AND o.ends_at > ${now}::timestamptz AND o.paused_at IS NULL`;
  return changed === 1;
}

/** Locks the serials in serial order (overlapping requests wait instead of deadlocking), then takes all or none. */
export async function claimSpecificUnits(
  db: RawDb, offerId: string, reservationId: string, serials: readonly number[],
): Promise<number[]> {
  const list = [...serials];
  const rows = await db.$queryRaw<{ serial: number; status: string }[]>`
    SELECT serial, status FROM units
    WHERE offer_id = ${offerId}::uuid AND serial = ANY(${list}::int[])
    ORDER BY serial FOR UPDATE`;
  const free = new Set(rows.filter((r) => r.status === 'free').map((r) => r.serial));
  const taken = list.filter((s) => !free.has(s)).sort((a, b) => a - b);
  if (taken.length > 0) return taken;
  const changed = await db.$executeRaw`
    UPDATE units SET status = 'reserved', reservation_id = ${reservationId}::uuid
    WHERE offer_id = ${offerId}::uuid AND serial = ANY(${list}::int[]) AND status = 'free'`;
  // The rows are locked and were all free, so a short count is a broken invariant, not "taken" (500).
  if (changed !== list.length) throw new Error('units update touched an unexpected number of rows');
  return [];
}

/**
 * "Any available": never waits, so it cannot take part in a deadlock (D44). Plan F1 step 6 accepts
 * that SKIP LOCKED can answer SOLD_OUT while `available > 0`: free units that a concurrent,
 * still-uncommitted reservation holds are skipped and may come back if it rolls back.
 */
export async function claimAnyUnits(
  db: RawDb, offerId: string, reservationId: string, quantity: number,
): Promise<number[]> {
  const rows = await db.$queryRaw<{ serial: number }[]>`
    WITH c AS (
      SELECT id FROM units WHERE offer_id = ${offerId}::uuid AND status = 'free'
      ORDER BY serial LIMIT ${quantity}::int FOR UPDATE SKIP LOCKED)
    UPDATE units u SET status = 'reserved', reservation_id = ${reservationId}::uuid
    FROM c WHERE u.id = c.id RETURNING u.serial`;
  return rows.map((r) => r.serial).sort((a, b) => a - b);
}
