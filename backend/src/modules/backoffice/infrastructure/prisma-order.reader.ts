import type { PrismaClient } from '../../../shared/db/prisma-client.js';
import type { DeliveryRecord, OrderFilter, OrderReader, OrderRecord, Page } from '../application/ports.js';

interface OrderRow {
  id: string; offer_id: string; offer_title: string; buyer_handle: string; beneficiary_handle: string; quantity: number;
  serials: number[] | null; amount_minor: bigint; currency: string; status: OrderRecord['status'];
  payment_status: OrderRecord['paymentStatus']; refund_reason: OrderRecord['refundReason']; refund_attempts: number;
  created_at: Date; paid_at: Date | null; confirmed_at: Date | null; refunded_at: Date | null;
}

function toRecord(row: OrderRow): OrderRecord {
  return {
    id: row.id, offerId: row.offer_id, offerTitle: row.offer_title, buyerHandle: row.buyer_handle,
    beneficiaryHandle: row.beneficiary_handle, quantity: row.quantity, serials: row.serials ?? [],
    amountMinor: Number(row.amount_minor), currency: row.currency, status: row.status, paymentStatus: row.payment_status,
    refundReason: row.refund_reason, refundAttempts: row.refund_attempts, createdAt: row.created_at, paidAt: row.paid_at,
    confirmedAt: row.confirmed_at, refundedAt: row.refunded_at,
  };
}

/** Read model of the back-office orders list and detail (REQ-30, D42). */
export class PrismaOrderReader implements OrderReader {
  constructor(private readonly prisma: PrismaClient) {}

  async list(filter: OrderFilter, limit: number, offset: number): Promise<Page<OrderRecord>> {
    const offerId = filter.offerId ?? null;
    const status = filter.status ?? null;
    const rows = await this.prisma.$queryRaw<OrderRow[]>`
      SELECT o.id::text AS id, o.offer_id::text AS offer_id, f.title AS offer_title, b.handle AS buyer_handle,
             r.handle AS beneficiary_handle, o.quantity, o.serials, o.amount_minor, o.currency, o.status, o.payment_status,
             o.refund_reason, o.refund_attempts, o.created_at, o.paid_at, o.confirmed_at, o.refunded_at
      FROM orders o JOIN offers f ON f.id = o.offer_id JOIN players b ON b.id = o.buyer_id JOIN players r ON r.id = o.beneficiary_id
      WHERE (${offerId}::uuid IS NULL OR o.offer_id = ${offerId}::uuid) AND (${status}::text IS NULL OR o.status = ${status}::text)
      ORDER BY o.created_at DESC, o.id LIMIT ${limit} OFFSET ${offset}`;
    const count = await this.prisma.$queryRaw<{ total: bigint }[]>`
      SELECT COUNT(*) AS total FROM orders o
      WHERE (${offerId}::uuid IS NULL OR o.offer_id = ${offerId}::uuid) AND (${status}::text IS NULL OR o.status = ${status}::text)`;
    return { rows: rows.map(toRecord), total: Number(count[0]?.total ?? 0) };
  }

  async find(id: string): Promise<(OrderRecord & { readonly deliveries: readonly DeliveryRecord[] }) | null> {
    const rows = await this.prisma.$queryRaw<OrderRow[]>`
      SELECT o.id::text AS id, o.offer_id::text AS offer_id, f.title AS offer_title, b.handle AS buyer_handle,
             r.handle AS beneficiary_handle, o.quantity, o.serials, o.amount_minor, o.currency, o.status, o.payment_status,
             o.refund_reason, o.refund_attempts, o.created_at, o.paid_at, o.confirmed_at, o.refunded_at
      FROM orders o JOIN offers f ON f.id = o.offer_id JOIN players b ON b.id = o.buyer_id JOIN players r ON r.id = o.beneficiary_id
      WHERE o.id = ${id}::uuid`;
    const row = rows[0];
    if (row === undefined) return null;
    const deliveries = await this.prisma.$queryRaw<{ provider_event_id: string; received_at: Date; outcome: string }[]>`
      SELECT provider_event_id, received_at, outcome FROM webhook_deliveries WHERE order_id = ${id}::uuid ORDER BY received_at, id`;
    return {
      ...toRecord(row),
      deliveries: deliveries.map((d) => ({ providerEventId: d.provider_event_id, receivedAt: d.received_at, outcome: d.outcome })),
    };
  }
}
