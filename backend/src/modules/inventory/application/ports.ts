export type StockType = 'pooled' | 'numbered';

export interface OfferForReserve {
  readonly id: string;
  readonly stockType: StockType;
  readonly totalUnits: number;
  readonly perPlayerLimit: number;
  readonly opensAt: Date;
  readonly endsAt: Date;
  readonly paused: boolean;
}

export interface NewReservation {
  readonly offerId: string;
  readonly buyerId: string;
  readonly beneficiaryId: string;
  readonly quantity: number;
  readonly expiresAt: Date;
}

export interface LockedReservation {
  readonly id: string;
  readonly offerId: string;
  readonly buyerId: string;
  readonly status: 'active' | 'confirmed' | 'expired' | 'released';
}

export interface ExpiredFilter {
  readonly now: Date;
  readonly limit: number;
  /** Lazy expiry (F1 step 2a) works on one offer; the sweeper (F3) on all. */
  readonly offerId?: string;
}

/**
 * Every statement the inventory flows run, bound to one database transaction. Lock order (D44):
 * reservation, then `player_offer_quota`, then `units`, then `offer_stock`; an implementation
 * must keep it.
 */
export interface InventoryTx {
  findOffer(offerId: string): Promise<OfferForReserve | null>;
  /** Creates the quota row if missing, then locks it; serialises one beneficiary per offer (F1 step 3). */
  lockQuota(playerId: string, offerId: string): Promise<void>;
  /** D26 `used`: active unexpired holds plus confirmed orders, one statement (F1 step 4). */
  countUsed(playerId: string, offerId: string, now: Date): Promise<number>;
  insertReservation(reservation: NewReservation): Promise<string>;
  /** The conditional counter UPDATE including the window and pause checks; false when it matched no row (F1 step 5). */
  moveToReserved(offerId: string, quantity: number, now: Date): Promise<boolean>;
  /** Locks the serials in serial order and takes them all or none; returns the serials that were not free. */
  claimSpecificUnits(offerId: string, reservationId: string, serials: readonly number[]): Promise<number[]>;
  /** `FOR UPDATE SKIP LOCKED`: returns the claimed serials, possibly fewer than asked. */
  claimAnyUnits(offerId: string, reservationId: string, quantity: number): Promise<number[]>;
  lockReservation(reservationId: string): Promise<LockedReservation | null>;
  /** Locks up to `limit` due active reservations, skipping locked ones, and returns their ids. */
  claimExpired(filter: ExpiredFilter): Promise<string[]>;
  /** Frees the units of locked active reservations and returns their counters (F2, F3), in lock order. */
  releaseReservations(ids: readonly string[], status: 'released' | 'expired', now: Date): Promise<void>;
}

export interface InventoryUnitOfWork {
  transaction<T>(work: (tx: InventoryTx) => Promise<T>): Promise<T>;
}

export interface ReservationRecord {
  readonly id: string;
  readonly offerId: string;
  readonly buyerId: string;
  readonly quantity: number;
  readonly status: 'active' | 'confirmed' | 'expired' | 'released';
  readonly expiresAt: Date;
  readonly serials: readonly number[];
}

export interface StockCounters {
  readonly total: number;
  readonly available: number;
  readonly reserved: number;
  readonly sold: number;
}

export interface UnitRecord {
  readonly serial: number;
  readonly status: 'free' | 'reserved' | 'sold';
  readonly mine: boolean;
}

/** Plain reads outside any transaction. */
export interface InventoryReader {
  findOffer(offerId: string): Promise<OfferForReserve | null>;
  findPlayerIdByHandle(handle: string): Promise<string | null>;
  findReservation(reservationId: string): Promise<ReservationRecord | null>;
  findStock(offerId: string): Promise<StockCounters | null>;
  /** Every serial of a numbered offer; `mine` is true for units of an active reservation whose buyer is `viewerId`. Null when the offer is not numbered or unknown. */
  findUnits(offerId: string, viewerId: string | null): Promise<UnitRecord[] | null>;
}
