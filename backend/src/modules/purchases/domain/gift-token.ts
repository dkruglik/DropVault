import { createHash, randomBytes } from 'node:crypto';

/** D32: 32 random bytes as base64url (43 characters). The raw value exists only in the email. */
export function newGiftToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Only this SHA-256 hex digest is stored (principle 5). */
export function hashGiftToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export const MAX_GIFT_EMAIL_ATTEMPTS = 8;
/** A claimed row is leased this long, so a crash after the claim commit retries; it must outlive the send timeout. */
export const GIFT_EMAIL_LEASE_MS = 30_000;

/**
 * Rows one outbox run may claim: the sends run one after another, each up to `timeoutMs`, so the
 * whole batch must finish before the lease on its rows ends (like the refund job, D43). A retry
 * after a send that may have been delivered (timeout) rotates the link: only the last mail works.
 */
export function giftEmailBatchSize(leaseMs: number, timeoutMs: number): number {
  return Math.max(1, Math.floor(leaseMs / timeoutMs) - 1);
}

/** F7 step 3: after the n-th failure the next try is `2^n` seconds later. */
export function giftEmailBackoffSeconds(attempts: number): number {
  return 2 ** attempts;
}

export type GiftClaimFailure = 'NOT_FOUND' | 'REVOKED' | 'ALREADY_CLAIMED' | 'EXPIRED';

export interface GiftClaimState {
  readonly recipientId: string;
  readonly claimedAt: Date | null;
  readonly revokedAt: Date | null;
}

/**
 * F7 step 4: why the atomic claim matched no row. Another player's or an unknown token is `NOT_FOUND`
 * (a 404, so a token is never confirmed to a stranger); then revoked, claimed, and otherwise expired.
 */
export function classifyClaimFailure(state: GiftClaimState | null, playerId: string): GiftClaimFailure {
  if (state === null || state.recipientId !== playerId) return 'NOT_FOUND';
  if (state.revokedAt !== null) return 'REVOKED';
  if (state.claimedAt !== null) return 'ALREADY_CLAIMED';
  return 'EXPIRED';
}
