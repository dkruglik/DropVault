import type { OrderDisplayStatus, OrderStatus } from '@dropvault/shared';
import type { ReservationState } from './payment-state-machine.js';

/** D39: expiry and cancel change only the hold, so a pending order's display status joins it. */
export function displayStatusOf(status: OrderStatus, hold: ReservationState): OrderDisplayStatus {
  if (status !== 'pending_payment') return status;
  if (hold === 'active_fresh') return 'pending';
  return hold === 'released' ? 'cancelled' : 'expired';
}
