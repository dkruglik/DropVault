import type { OrderStatus, RefundReason, DeliveryOutcome } from '@dropvault/shared';

export interface NewDrop {
  readonly gameId: number;
  readonly title: string;
  readonly category: string;
  readonly stockType: 'pooled' | 'numbered';
  readonly totalUnits: number;
  readonly priceMinor: number;
  readonly perPlayerLimit: number;
  readonly opensAt: Date;
  readonly endsAt: Date;
}

/** One drop (offer) with its counters, as the back office reads it. */
export interface DropRecord extends NewDrop {
  readonly id: string;
  readonly gameName: string;
  readonly currency: string;
  readonly pausedAt: Date | null;
  readonly available: number;
  readonly reserved: number;
  readonly sold: number;
}

export interface StockCounts {
  readonly total: number;
  readonly available: number;
  readonly reserved: number;
  readonly sold: number;
}

export interface Page<T> {
  readonly rows: readonly T[];
  readonly total: number;
}

export interface DropRepository {
  /** One transaction: the inventory's `createDrop` (offer, stock, units; 409 DROP_EXISTS) plus the audit row. Returns the new id. */
  create(drop: NewDrop, actorId: string, now: Date): Promise<string>;
  find(id: string): Promise<DropRecord | null>;
  list(limit: number, offset: number): Promise<Page<DropRecord>>;
  stock(id: string): Promise<StockCounts | null>;
  /** Idempotent; the audit row is written only on a real change. Null when the drop does not exist. */
  setPaused(id: string, paused: boolean, actorId: string, now: Date): Promise<{ readonly pausedAt: Date | null } | null>;
}

export interface OrderRecord {
  readonly id: string;
  readonly offerId: string;
  readonly offerTitle: string;
  readonly buyerHandle: string;
  readonly beneficiaryHandle: string;
  readonly quantity: number;
  readonly serials: readonly number[];
  readonly amountMinor: number;
  readonly currency: string;
  readonly status: OrderStatus;
  readonly paymentStatus: 'pending' | 'succeeded' | 'failed' | 'refunded';
  readonly refundReason: RefundReason | null;
  readonly refundAttempts: number;
  readonly createdAt: Date;
  readonly paidAt: Date | null;
  readonly confirmedAt: Date | null;
  readonly refundedAt: Date | null;
}

export interface DeliveryRecord {
  readonly providerEventId: string;
  readonly receivedAt: Date;
  readonly outcome: DeliveryOutcome | string;
}

export interface OrderFilter {
  readonly offerId?: string | undefined;
  readonly status?: OrderStatus | undefined;
}

export interface OrderReader {
  list(filter: OrderFilter, limit: number, offset: number): Promise<Page<OrderRecord>>;
  find(id: string): Promise<(OrderRecord & { readonly deliveries: readonly DeliveryRecord[] }) | null>;
}

/** The catalog's cache switch (D7): every back-office write on offers clears it. */
export interface CatalogCache {
  invalidateCatalogCache(): void;
}

/** The payments module's refund actions (F8, D43). */
export interface RefundActions {
  refund(orderId: string, actorId: string): Promise<void>;
  retry(orderId: string, actorId: string): Promise<void>;
}

export interface KpiSource {
  execute(): Promise<{ readonly paidUnfulfilled: number; readonly refundFailed: number }>;
}
