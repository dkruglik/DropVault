import { ORDER_STATUSES, type OrderStatus } from '@dropvault/shared';

export { ORDER_STATUSES, type OrderStatus };
export type WebhookEventType = 'succeeded' | 'failed';

/** The hold behind an order, as the F5 table sees it. */
export const RESERVATION_STATES = ['active_fresh', 'active_expired', 'expired', 'released'] as const;
export type ReservationState = (typeof RESERVATION_STATES)[number];

export type WebhookDecision =
  /** F5: `confirmReservation`, then the order is `confirmed`. */
  | { readonly kind: 'confirm' }
  /** F6: money in with no usable hold: fulfil if stock allows, else refund. */
  | { readonly kind: 'late' }
  /**
   * D31: the order fails; an `active` hold's units go back at once. `release` is the status the hold
   * ends in: `released` for a fresh one, `expired` for one past `expires_at` (D39 display), null when
   * there is nothing to release.
   */
  | { readonly kind: 'fail'; readonly release: 'released' | 'expired' | null }
  /** `ignored_terminal`: the event changes nothing. */
  | { readonly kind: 'ignore' };

/**
 * The F5 table, keyed by order status (D45). Money-in always wins (D5): only a `succeeded`
 * can leave `failed`; `confirmed` and the refund states absorb every event.
 */
export function decideWebhook(status: OrderStatus, event: WebhookEventType, hold: ReservationState): WebhookDecision {
  if (status === 'pending_payment') {
    if (event === 'succeeded') return hold === 'active_fresh' ? { kind: 'confirm' } : { kind: 'late' };
    if (hold === 'active_fresh') return { kind: 'fail', release: 'released' };
    return { kind: 'fail', release: hold === 'active_expired' ? 'expired' : null };
  }
  if (status === 'failed' && event === 'succeeded') return { kind: 'late' };
  return { kind: 'ignore' };
}
