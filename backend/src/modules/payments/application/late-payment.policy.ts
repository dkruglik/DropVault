import type { RefundReason } from '@dropvault/shared';
import type { ReservationDetail } from '../../inventory/index.js';
import { lateRefusal } from '../domain/late-refusal.js';
import type { OrderRow, PaymentsTx } from './ports.js';

export type LateOutcome = 'late_fulfilled' | 'late_refunded';

const MS_PER_MINUTE = 60_000;

/**
 * F6: a `succeeded` payment with no usable hold. Money is never kept without a unit: fulfil from stock
 * if the drop is still on and the limit holds, else the order goes to `refund_pending`. Runs inside the
 * F5 transaction with the order and the old reservation already locked; the quota lock comes next (D44).
 */
export class LatePaymentPolicy {
  constructor(private readonly holdMinutes: number) {}

  async resolve(
    tx: PaymentsTx, order: OrderRow, old: ReservationDetail, sessionId: string, now: Date,
  ): Promise<LateOutcome> {
    const inv = tx.inventory;
    await inv.lockQuota(order.beneficiaryId, order.offerId);
    // A hold still `active` past its expiry is expired exactly as the sweeper does; released or expired ones stay history.
    if (old.status === 'active') await inv.releaseReservations([old.id], 'expired', now);
    const offer = await inv.findOffer(order.offerId);
    if (offer === null) throw new Error('order without offer');
    const used = await inv.countUsed(order.beneficiaryId, order.offerId, now);
    const refusal = lateRefusal({ now, endsAt: offer.endsAt, used, quantity: order.quantity, limit: offer.perPlayerLimit });
    if (refusal !== null) return this.refund(tx, order, refusal, sessionId, now);
    const hold = await inv.tryReReserve(
      {
        offerId: order.offerId, buyerId: order.buyerId, beneficiaryId: order.beneficiaryId, quantity: order.quantity,
        stockType: offer.stockType, preferredSerials: order.serials,
        expiresAt: new Date(now.getTime() + this.holdMinutes * MS_PER_MINUTE),
      },
      now,
    );
    if (hold === null) return this.refund(tx, order, 'late_sold_out', sessionId, now);
    const sold = await inv.confirmReservation(hold.reservationId, order.id, now);
    if (sold === null) throw new Error('a fresh hold failed to confirm');
    await tx.markConfirmed(order.id, { sessionId, repoint: { reservationId: hold.reservationId, serials: sold.serials } }, now);
    return 'late_fulfilled';
  }

  private async refund(
    tx: PaymentsTx, order: OrderRow, reason: RefundReason, sessionId: string, now: Date,
  ): Promise<LateOutcome> {
    await tx.markRefundPending(order.id, reason, sessionId, now);
    return 'late_refunded';
  }
}
