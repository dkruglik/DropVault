import type { Purchase } from '@dropvault/shared';
import { describeOrder } from '../../../shared/lib/orderMessages';

/** "Gift for bob" / "Gift from carol — unclaimed"; null for a purchase made for oneself. */
export function giftLabel(p: Purchase): string | null {
  if (p.direction === 'sent') return `Gift for ${p.beneficiaryHandle}`;
  if (p.direction === 'received') return `Gift from ${p.buyerHandle} — ${p.giftClaim ?? 'unclaimed'}`;
  return null;
}

/** The unclaimed/claimed/revoked state of a gift this player sent (the received label already carries it). */
export function sentClaimNote(p: Purchase): string | null {
  return p.direction === 'sent' && p.giftClaim !== null ? p.giftClaim : null;
}

/** Same wording as the checkout result page (D6, D39). */
export function statusText(p: Purchase): string {
  const displayStatus = p.status === 'pending_payment' ? 'pending' : p.status;
  return describeOrder({ displayStatus, refundReason: p.refundReason }).title;
}
