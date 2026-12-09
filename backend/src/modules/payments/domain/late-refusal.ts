import type { RefundReason } from '@dropvault/shared';

export interface LateCheck {
  readonly now: Date;
  readonly endsAt: Date;
  /** D26 `used` of the beneficiary under the quota lock. */
  readonly used: number;
  readonly quantity: number;
  readonly limit: number;
}

/** F6 step 2 (checks before any write): the drop ended, or the limit would be exceeded. */
export function lateRefusal(c: LateCheck): Extract<RefundReason, 'late_ended' | 'late_limit'> | null {
  if (c.now.getTime() >= c.endsAt.getTime()) return 'late_ended';
  return c.used + c.quantity > c.limit ? 'late_limit' : null;
}
