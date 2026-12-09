import type { GiftClaimState } from '../domain/gift-token.js';
import type { DueGift, GiftClaimStore, GiftEmailStore } from '../application/ports.js';
import type { RawDb } from './raw-db.js';

/** D32: one UPDATE decides; a refund's `revoked_at` write and this claim serialise on the row lock (F7). */
export class PrismaGiftClaimStore implements GiftClaimStore {
  constructor(private readonly db: RawDb) {}

  async tryClaim(tokenHash: string, playerId: string, now: Date): Promise<string | null> {
    const rows = await this.db.$queryRaw<{ order_id: string }[]>`
      UPDATE gift_claims SET claimed_at = ${now}::timestamptz
      WHERE token_hash = ${tokenHash} AND recipient_id = ${playerId}::uuid AND claimed_at IS NULL
        AND revoked_at IS NULL AND expires_at > ${now}::timestamptz
      RETURNING order_id::text AS order_id`;
    return rows[0]?.order_id ?? null;
  }

  async findState(tokenHash: string): Promise<GiftClaimState | null> {
    const rows = await this.db.$queryRaw<{ recipient_id: string; claimed_at: Date | null; revoked_at: Date | null }[]>`
      SELECT recipient_id::text AS recipient_id, claimed_at, revoked_at FROM gift_claims WHERE token_hash = ${tokenHash}`;
    const row = rows[0];
    return row === undefined ? null : { recipientId: row.recipient_id, claimedAt: row.claimed_at, revokedAt: row.revoked_at };
  }
}

/** The outbox statements (F7); `claimDue` and `assignToken` run on the scheduler's locked transaction. */
export class PrismaGiftEmailStore implements GiftEmailStore {
  constructor(private readonly db: RawDb) {}

  async claimDue(now: Date, leaseUntil: Date, limit: number): Promise<DueGift[]> {
    const rows = await this.db.$queryRaw<
      { id: number; email: string; buyer: string; title: string; quantity: number; attempts: number }[]
    >`
      WITH due AS (
        SELECT id FROM gift_claims
        WHERE email_status = 'pending' AND revoked_at IS NULL AND next_attempt_at <= ${now}::timestamptz
        ORDER BY next_attempt_at LIMIT ${limit}::int FOR UPDATE SKIP LOCKED),
      leased AS (
        UPDATE gift_claims g SET next_attempt_at = ${leaseUntil}::timestamptz
        FROM due WHERE g.id = due.id
        RETURNING g.id, g.order_id, g.recipient_id, g.email_attempts)
      SELECT l.id, r.email, b.handle AS buyer, f.title, o.quantity, l.email_attempts AS attempts
      FROM leased l JOIN orders o ON o.id = l.order_id JOIN players r ON r.id = l.recipient_id
      JOIN players b ON b.id = o.buyer_id JOIN offers f ON f.id = o.offer_id
      ORDER BY l.id`;
    return rows.map((r) => ({
      id: r.id, recipientEmail: r.email, buyerHandle: r.buyer, offerTitle: r.title, quantity: r.quantity, attempts: r.attempts,
    }));
  }

  async assignToken(id: number, tokenHash: string, expiresAt: Date): Promise<void> {
    const changed = await this.db.$executeRaw`
      UPDATE gift_claims SET token_hash = ${tokenHash}, expires_at = ${expiresAt}::timestamptz
      WHERE id = ${id}::int AND email_status = 'pending' AND revoked_at IS NULL`;
    // The row was locked by this transaction's claim, so a miss means the lease invariant broke: roll the claim back.
    if (changed !== 1) throw new Error('gift claim invariant violated in assignToken');
  }

  async isSendable(id: number): Promise<boolean> {
    const rows = await this.db.$queryRaw<{ ok: number }[]>`
      SELECT 1 AS ok FROM gift_claims WHERE id = ${id}::int AND email_status = 'pending' AND revoked_at IS NULL`;
    return rows.length === 1;
  }

  async markSent(id: number, expiresAt: Date): Promise<void> {
    await this.db.$executeRaw`
      UPDATE gift_claims SET email_status = 'sent', next_attempt_at = NULL, expires_at = ${expiresAt}::timestamptz
      WHERE id = ${id}::int AND email_status = 'pending'`;
  }

  async recordFailure(id: number, attempts: number, nextAt: Date | null): Promise<void> {
    if (nextAt === null) {
      await this.db.$executeRaw`
        UPDATE gift_claims SET email_status = 'dead', email_attempts = ${attempts}::int, next_attempt_at = NULL,
          token_hash = NULL, expires_at = NULL
        WHERE id = ${id}::int AND email_status = 'pending'`;
      return;
    }
    await this.db.$executeRaw`
      UPDATE gift_claims SET email_attempts = ${attempts}::int, next_attempt_at = ${nextAt}::timestamptz
      WHERE id = ${id}::int AND email_status = 'pending'`;
  }
}
