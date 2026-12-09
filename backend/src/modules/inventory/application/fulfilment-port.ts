import type { InventoryTx, OfferForReserve, StockType } from './ports.js';

export interface ReservationDetail {
  readonly id: string;
  readonly offerId: string;
  readonly buyerId: string;
  readonly beneficiaryId: string;
  readonly quantity: number;
  readonly status: 'active' | 'confirmed' | 'expired' | 'released';
  readonly expiresAt: Date;
  /** Serials the hold has (numbered only), ascending. */
  readonly serials: readonly number[];
}

export interface ReReserveInput {
  readonly offerId: string;
  readonly buyerId: string;
  readonly beneficiaryId: string;
  readonly quantity: number;
  readonly stockType: StockType;
  /** Tried first (F6: the order's own serials), then the lowest free ones. */
  readonly preferredSerials: readonly number[];
  readonly expiresAt: Date;
}

export interface ReReserveResult {
  readonly reservationId: string;
  readonly serials: readonly number[];
}

/**
 * What `payments` needs from the inventory inside its own transaction (F4, F5, F6). Lock order
 * D44: reservation, quota, units, counters; the caller locks the order first.
 */
export interface FulfilmentTx extends Pick<InventoryTx, 'lockQuota' | 'countUsed' | 'releaseReservations'> {
  findOffer(offerId: string): Promise<OfferForReserve | null>;
  /** `FOR UPDATE`; null when unknown. */
  lockReservationDetail(reservationId: string): Promise<ReservationDetail | null>;
  /**
   * Conditional confirm (F5): reservation `confirmed` only while `active` and unexpired, its units `sold`
   * with the order id, counters `reserved -= q, sold += q`. Null when the hold was no longer fresh.
   */
  confirmReservation(reservationId: string, orderId: string, now: Date): Promise<{ serials: number[] } | null>;
  /**
   * F6 `tryReReserve`: a new active hold with no window or pause predicate (the caller checked the end).
   * Writes nothing and returns null when stock cannot cover the quantity, so no savepoint is needed.
   */
  tryReReserve(input: ReReserveInput, now: Date): Promise<ReReserveResult | null>;
}
