import type { GiftClaimState as GiftClaimView, OrderStatus, PurchaseDirection, RefundReason } from '@dropvault/shared';
import type { GiftClaimState } from '../domain/gift-token.js';

/** A purchase as the reader returns it; the route turns dates into ISO strings. */
export interface PurchaseRecord {
  readonly orderId: string;
  readonly offerId: string;
  readonly offerTitle: string;
  readonly gameName: string;
  readonly quantity: number;
  readonly serials: readonly number[];
  readonly amountMinor: number;
  readonly currency: string;
  readonly status: OrderStatus;
  readonly refundReason: RefundReason | null;
  readonly receiptId: string | null;
  readonly createdAt: Date;
  readonly confirmedAt: Date | null;
  readonly buyerHandle: string;
  readonly beneficiaryHandle: string;
  readonly direction: PurchaseDirection;
  readonly giftClaim: GiftClaimView | null;
}

export interface ReceiptRecord {
  readonly id: string;
  readonly issuedAt: Date;
  readonly purchase: PurchaseRecord;
}

export interface Viewer {
  readonly id: string;
  readonly isAdmin: boolean;
}

/** Every read filters in SQL by `buyer_id = me OR beneficiary_id = me` (principle 4); admins may read receipts. */
export interface PurchaseReader {
  list(playerId: string, limit: number, offset: number): Promise<PurchaseRecord[]>;
  findByOrder(orderId: string, playerId: string): Promise<PurchaseRecord | null>;
  findReceipt(receiptId: string, viewer: Viewer): Promise<ReceiptRecord | null>;
}

export interface GiftClaimStore {
  /** The atomic claim (D32): one UPDATE guarded by recipient, unclaimed, unrevoked and unexpired; the order id, or null for zero rows. */
  tryClaim(tokenHash: string, playerId: string, now: Date): Promise<string | null>;
  findState(tokenHash: string): Promise<GiftClaimState | null>;
}

/** A leased outbox row: who gets the mail and what it says. */
export interface DueGift {
  readonly id: number;
  readonly recipientEmail: string;
  readonly buyerHandle: string;
  readonly offerTitle: string;
  readonly quantity: number;
  readonly attempts: number;
}

export interface GiftEmailStore {
  /** Picks due pending rows with `SKIP LOCKED` and leases them (`next_attempt_at = leaseUntil`). */
  claimDue(now: Date, leaseUntil: Date, limit: number): Promise<DueGift[]>;
  /** Overwrites the hash (so only the latest email's link works) and sets a provisional expiry; `markSent` makes it exact. */
  assignToken(id: number, tokenHash: string, expiresAt: Date): Promise<void>;
  /** True while the row is still `pending` and not revoked: checked right before the send. */
  isSendable(id: number): Promise<boolean>;
  /** `sent`, with `expires_at = sentAt + TTL` (D32). */
  markSent(id: number, expiresAt: Date): Promise<void>;
  /** Next try at `nextAt`, or `dead` (hash cleared) when null. */
  recordFailure(id: number, attempts: number, nextAt: Date | null): Promise<void>;
}
