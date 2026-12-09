import type { GiftClaimState, OrderStatus, PurchaseDirection, RefundReason } from '@dropvault/shared';
import type { PrismaClient } from '../../../shared/db/prisma-client.js';
import type { PurchaseReader, PurchaseRecord, ReceiptRecord, Viewer } from '../application/ports.js';

interface Row {
  order_id: string; offer_id: string; offer_title: string; game_name: string; quantity: number; serials: number[] | null;
  amount_minor: bigint; currency: string; status: OrderStatus; refund_reason: RefundReason | null; receipt_id: string | null;
  created_at: Date; confirmed_at: Date | null; buyer_id: string; buyer_handle: string; beneficiary_id: string;
  beneficiary_handle: string; is_gift: boolean; claimed_at: Date | null; revoked_at: Date | null; issued_at: Date | null;
}

/** Orders that are purchases: paid (or refunded after payment); a pending or failed one is not. */
const LISTED = ['confirmed', 'refund_pending', 'refund_failed', 'refunded'];

function directionOf(row: Row, viewerId: string): PurchaseDirection {
  if (row.buyer_id === viewerId && row.beneficiary_id === viewerId) return 'own';
  if (row.beneficiary_id === viewerId) return 'received';
  return row.buyer_id === viewerId ? 'sent' : 'other';
}

function giftClaimOf(row: Row): GiftClaimState | null {
  if (!row.is_gift) return null;
  if (row.revoked_at !== null) return 'revoked';
  return row.claimed_at === null ? 'unclaimed' : 'claimed';
}

function toPurchase(row: Row, viewerId: string): PurchaseRecord {
  return {
    orderId: row.order_id, offerId: row.offer_id, offerTitle: row.offer_title, gameName: row.game_name,
    quantity: row.quantity, serials: row.serials ?? [], amountMinor: Number(row.amount_minor), currency: row.currency,
    status: row.status, refundReason: row.refund_reason, receiptId: row.receipt_id, createdAt: row.created_at,
    confirmedAt: row.confirmed_at, buyerHandle: row.buyer_handle, beneficiaryHandle: row.beneficiary_handle,
    direction: directionOf(row, viewerId), giftClaim: giftClaimOf(row),
  };
}

/** Every read filters in SQL by buyer or beneficiary (principle 4, REQ-27); only receipts have the admin way in. */
export class PrismaPurchaseReader implements PurchaseReader {
  constructor(private readonly prisma: PrismaClient) {}

  async list(playerId: string, limit: number, offset: number): Promise<PurchaseRecord[]> {
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT o.id::text AS order_id, o.offer_id::text AS offer_id, f.title AS offer_title, g.name AS game_name, o.quantity,
             o.serials, o.amount_minor, o.currency, o.status, o.refund_reason, rc.id AS receipt_id, rc.issued_at,
             o.created_at, o.confirmed_at, o.buyer_id::text AS buyer_id, b.handle AS buyer_handle,
             o.beneficiary_id::text AS beneficiary_id, bn.handle AS beneficiary_handle,
             (gc.id IS NOT NULL) AS is_gift, gc.claimed_at, gc.revoked_at
      FROM orders o
      JOIN offers f ON f.id = o.offer_id JOIN games g ON g.id = f.game_id
      JOIN players b ON b.id = o.buyer_id JOIN players bn ON bn.id = o.beneficiary_id
      LEFT JOIN receipts rc ON rc.order_id = o.id LEFT JOIN gift_claims gc ON gc.order_id = o.id
      WHERE (o.buyer_id = ${playerId}::uuid OR o.beneficiary_id = ${playerId}::uuid) AND o.status = ANY(${LISTED}::text[])
      ORDER BY o.created_at DESC, o.id LIMIT ${limit}::int OFFSET ${offset}::int`;
    return rows.map((row) => toPurchase(row, playerId));
  }

  async findByOrder(orderId: string, playerId: string): Promise<PurchaseRecord | null> {
    const row = await this.one(orderId, playerId, false);
    return row === null ? null : toPurchase(row, playerId);
  }

  async findReceipt(receiptId: string, viewer: Viewer): Promise<ReceiptRecord | null> {
    const found = await this.prisma.$queryRaw<{ order_id: string }[]>`
      SELECT order_id::text AS order_id FROM receipts WHERE id = ${receiptId}`;
    if (found[0] === undefined) return null;
    const row = await this.one(found[0].order_id, viewer.id, viewer.isAdmin);
    if (row?.receipt_id == null || row.issued_at === null) return null;
    return { id: row.receipt_id, issuedAt: row.issued_at, purchase: toPurchase(row, viewer.id) };
  }

  /** One order, still filtered by the viewer in SQL unless an admin reads a receipt. */
  private async one(orderId: string, viewerId: string, admin: boolean): Promise<Row | null> {
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT o.id::text AS order_id, o.offer_id::text AS offer_id, f.title AS offer_title, g.name AS game_name, o.quantity,
             o.serials, o.amount_minor, o.currency, o.status, o.refund_reason, rc.id AS receipt_id, rc.issued_at,
             o.created_at, o.confirmed_at, o.buyer_id::text AS buyer_id, b.handle AS buyer_handle,
             o.beneficiary_id::text AS beneficiary_id, bn.handle AS beneficiary_handle,
             (gc.id IS NOT NULL) AS is_gift, gc.claimed_at, gc.revoked_at
      FROM orders o
      JOIN offers f ON f.id = o.offer_id JOIN games g ON g.id = f.game_id
      JOIN players b ON b.id = o.buyer_id JOIN players bn ON bn.id = o.beneficiary_id
      LEFT JOIN receipts rc ON rc.order_id = o.id LEFT JOIN gift_claims gc ON gc.order_id = o.id
      WHERE o.id = ${orderId}::uuid
        AND (o.buyer_id = ${viewerId}::uuid OR o.beneficiary_id = ${viewerId}::uuid OR ${admin}::boolean)`;
    return rows[0] ?? null;
  }
}
