import type { ApiError } from '../../../shared/lib/api-client';

/** What ReservationPanel needs from the checkout flow; part 2 backs it with a real mutation. */
export interface CheckoutController {
  start: () => void;
  isPending: boolean;
  error: ApiError | null;
}

/**
 * TODO(it-10 part 2): call `POST /api/reservations/:id/checkout` through a `CheckoutApi`, then redirect the
 * browser to the provider's pay page. The request/response contract (shared zod schema) does not exist yet,
 * so this placeholder does nothing; the panel and its tests already depend only on `CheckoutController`.
 */
export function useCheckout(reservationId: string): CheckoutController {
  void reservationId;
  return { start: () => undefined, isPending: false, error: null };
}
