import type { OrderStatus, RefundReason } from '@dropvault/shared';
import type { PrismaClient } from '../../../shared/db/prisma-client.js';
import type {
  KpiReader, OrderReader, OrderRef, OrderView, PaidUnfulfilledKpi, PaymentsStore,
} from '../application/ports.js';

const GRACE_SECONDS = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** D22 KPI. `paid_at` is set once and never moved by lease or attempt updates, so the age is stable. */
export class PrismaKpiReader implements KpiReader {
  constructor(private readonly prisma: PrismaClient) {}

  async read(now: Date): Promise<PaidUnfulfilledKpi> {
    const rows = await this.prisma.$queryRaw<{ unfulfilled: bigint; failed: bigint }[]>`
      SELECT
        COUNT(*) FILTER (WHERE payment_status = 'succeeded' AND status IN ('refund_pending', 'refund_failed')
          AND refund_reason IN ('late_sold_out', 'late_ended', 'late_limit')
          AND paid_at <= ${now}::timestamptz - make_interval(secs => ${GRACE_SECONDS}::int)) AS unfulfilled,
        COUNT(*) FILTER (WHERE status = 'refund_failed') AS failed
      FROM orders`;
    return { paidUnfulfilled: Number(rows[0]?.unfulfilled ?? 0), refundFailed: Number(rows[0]?.failed ?? 0) };
  }
}

interface ViewRow {
  id: string; offer_id: string; quantity: number; amount_minor: bigint; currency: string; status: OrderStatus;
  hold_status: string; hold_fresh: boolean; refund_reason: RefundReason | null; serials: number[] | null;
  receipt_id: string | null; created_at: Date; paid_at: Date | null;
}

function holdState(row: ViewRow): OrderView['holdState'] {
  if (row.hold_status === 'active') return row.hold_fresh ? 'active_fresh' : 'active_expired';
  return row.hold_status === 'expired' ? 'expired' : 'released';
}

export class PrismaOrderReader implements OrderReader {
  constructor(private readonly prisma: PrismaClient) {}

  async findForPlayer(orderId: string, playerId: string, now: Date): Promise<OrderView | null> {
    const rows = await this.prisma.$queryRaw<ViewRow[]>`
      SELECT o.id::text AS id, o.offer_id::text AS offer_id, o.quantity, o.amount_minor, o.currency, o.status,
             r.status AS hold_status, (r.expires_at > ${now}::timestamptz) AS hold_fresh, o.refund_reason, o.serials,
             rc.id AS receipt_id, o.created_at, o.paid_at
      FROM orders o JOIN reservations r ON r.id = o.reservation_id
      LEFT JOIN receipts rc ON rc.order_id = o.id
      WHERE o.id = ${orderId}::uuid AND (o.buyer_id = ${playerId}::uuid OR o.beneficiary_id = ${playerId}::uuid)`;
    const row = rows[0];
    if (row === undefined) return null;
    return {
      id: row.id, offerId: row.offer_id, quantity: row.quantity, amountMinor: Number(row.amount_minor),
      currency: row.currency, status: row.status, holdState: holdState(row), refundReason: row.refund_reason,
      serials: row.serials ?? [], receiptId: row.receipt_id, createdAt: row.created_at, paidAt: row.paid_at,
    };
  }
}

export class PrismaPaymentsStore implements PaymentsStore {
  constructor(private readonly prisma: PrismaClient) {}

  /** Two indexed lookups (primary key, then the unique session id); an OR would scan the table. */
  async findOfferIdOfOrder(ref: OrderRef): Promise<string | null> {
    if (ref.orderId !== null && UUID.test(ref.orderId)) {
      const byId = await this.prisma.$queryRaw<{ offer_id: string }[]>`
        SELECT offer_id::text AS offer_id FROM orders WHERE id = ${ref.orderId}::uuid`;
      if (byId[0] !== undefined) return byId[0].offer_id;
    }
    const bySession = await this.prisma.$queryRaw<{ offer_id: string }[]>`
      SELECT offer_id::text AS offer_id FROM orders WHERE provider_session_id = ${ref.sessionId}`;
    return bySession[0]?.offer_id ?? null;
  }

  async storeProviderSession(orderId: string, sessionId: string): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE orders SET provider_session_id = ${sessionId} WHERE id = ${orderId}::uuid AND provider_session_id IS NULL`;
  }
}
