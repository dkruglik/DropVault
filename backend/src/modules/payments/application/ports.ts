import type { OrderStatus, RefundReason } from '@dropvault/shared';
import type { FulfilmentTx, ReservationDetail } from '../../inventory/index.js';

export type WebhookOutcome = 'applied' | 'ignored_terminal' | 'late_fulfilled' | 'late_refunded';
export type DeliveryOutcome = WebhookOutcome | 'duplicate' | 'unknown_order' | 'amount_mismatch';

/** The slice of an order the payment flows decide on. */
export interface OrderRow {
  readonly id: string;
  readonly reservationId: string;
  readonly buyerId: string;
  readonly beneficiaryId: string;
  readonly offerId: string;
  readonly quantity: number;
  readonly status: OrderStatus;
  readonly amountMinor: number;
  readonly currency: string;
  readonly serials: readonly number[];
  readonly providerSessionId: string | null;
}

export interface OrderRef {
  readonly orderId: string | null;
  readonly sessionId: string;
}

export interface ProviderEvent {
  readonly providerEventId: string;
  readonly type: 'succeeded' | 'failed';
  readonly sessionId: string;
  readonly payload: unknown;
}

export interface ConfirmedOrder {
  readonly sessionId: string;
  /** F6: the order moves to a new hold with the units actually sold. */
  readonly repoint?: { readonly reservationId: string; readonly serials: readonly number[] };
}

/** Every payments statement bound to one transaction. Lock order D44: order first, then the inventory's. */
export interface PaymentsTx {
  readonly inventory: FulfilmentTx;
  /** `FOR UPDATE`, by order id with a fallback to the provider session id (F5 step 2). */
  lockOrder(ref: OrderRef): Promise<OrderRow | null>;
  /** Plain read, no lock (F4 step 1). */
  findOrderByReservation(reservationId: string): Promise<OrderRow | null>;
  /** F4 step 1: the `pending_payment` order with the price copy; `ON CONFLICT DO NOTHING`, then the stored row. */
  ensureOrder(reservation: ReservationDetail): Promise<OrderRow>;
  /** `ON CONFLICT (provider_event_id) DO NOTHING`; true when the row is new (D5). */
  recordEvent(orderId: string, event: ProviderEvent, now: Date): Promise<boolean>;
  setEventOutcome(providerEventId: string, outcome: WebhookOutcome): Promise<void>;
  recordDelivery(providerEventId: string, orderId: string | null, outcome: DeliveryOutcome, now: Date): Promise<void>;
  markFailed(orderId: string, now: Date): Promise<void>;
  /** `confirmed`/`succeeded`, receipt, and a `gift_claims` row for a gift (F5 step 4). */
  markConfirmed(orderId: string, confirmed: ConfirmedOrder, now: Date): Promise<void>;
  /** `refund_pending`/`succeeded`, due at once (F6 step 3). */
  markRefundPending(orderId: string, reason: RefundReason, sessionId: string, now: Date): Promise<void>;
  /**
   * F8: an admin starts a refund of a `confirmed` order (reason `admin`, its unsent gift link is revoked) or
   * retries a `refund_failed` one (attempts reset). Due at once; writes the audit row.
   */
  startAdminRefund(orderId: string, from: 'confirmed' | 'refund_failed', actorId: string, now: Date): Promise<void>;
}

export interface PaymentsUnitOfWork {
  transaction<T>(work: (tx: PaymentsTx) => Promise<T>): Promise<T>;
}

/** Plain reads and the one write that follows a provider call (F4 step 2). */
export interface PaymentsStore {
  findOfferIdOfOrder(ref: OrderRef): Promise<string | null>;
  storeProviderSession(orderId: string, sessionId: string): Promise<void>;
}

export interface CreateSessionInput {
  readonly orderId: string;
  readonly amountMinor: number;
  readonly currency: string;
}

export interface ProviderSession {
  readonly sessionId: string;
  readonly redirectUrl: string;
}

export type RefundResult = { readonly ok: true } | { readonly ok: false; readonly status: string; readonly code: string };

/** The extension point for a real PSP (§4.1). Only `RefundJob` calls `refund` (D43). */
export interface PaymentProviderPort {
  /** Idempotency-Key `checkout:<orderId>`; throws `ProviderUnavailableError` on timeout, 5xx or an invalid reply. */
  createSession(input: CreateSessionInput): Promise<ProviderSession>;
  /** Idempotency-Key `refund:<orderId>`; a failure is a result, never a throw. */
  refund(input: { readonly orderId: string; readonly sessionId: string }): Promise<RefundResult>;
}

export interface ClaimedRefund {
  readonly orderId: string;
  readonly sessionId: string | null;
  readonly attempts: number;
}

/** The refund statements (D43); the claim runs on the scheduler's locked transaction, the rest on the client. */
export interface RefundStore {
  /** Picks due `refund_pending` rows with SKIP LOCKED and leases them: `next_refund_at = leaseUntil`. */
  claimDue(now: Date, leaseUntil: Date, limit: number): Promise<ClaimedRefund[]>;
  markRefunded(orderId: string, now: Date): Promise<void>;
  /** Stores the attempt count and the next try, or `refund_failed` (no longer due) when `nextAt` is null. */
  recordFailure(orderId: string, attempts: number, nextAt: Date | null, now: Date): Promise<void>;
}

export interface PaidUnfulfilledKpi {
  readonly paidUnfulfilled: number;
  readonly refundFailed: number;
}

export interface KpiReader {
  read(now: Date): Promise<PaidUnfulfilledKpi>;
}

export interface OrderView {
  readonly id: string;
  readonly offerId: string;
  readonly quantity: number;
  readonly amountMinor: number;
  readonly currency: string;
  readonly status: OrderStatus;
  readonly holdState: 'active_fresh' | 'active_expired' | 'expired' | 'released';
  readonly refundReason: RefundReason | null;
  readonly serials: readonly number[];
  readonly receiptId: string | null;
  readonly createdAt: Date;
  readonly paidAt: Date | null;
}

export interface OrderReader {
  /** Filters in SQL by `buyer_id = me OR beneficiary_id = me`; null otherwise (REQ-27). */
  findForPlayer(orderId: string, playerId: string, now: Date): Promise<OrderView | null>;
}
