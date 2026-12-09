import { useEffect, useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import { useServices } from '../../../app/services';
import { ApiError } from '../../../shared/lib/api-client';

/** What ReservationPanel needs from the checkout flow. */
export interface CheckoutController {
  start: () => void;
  isPending: boolean;
  error: ApiError | null;
}

/** Sends the browser to the provider's pay page; replaced in tests. */
export type Redirect = (url: string) => void;

const browserRedirect: Redirect = (url) => window.location.assign(url);

/** The pay page is on another origin but must be a web page: https, or http only from an http page (local dev). */
export function isWebRedirect(url: string, pageProtocol: string): boolean {
  try {
    const { protocol } = new URL(url);
    return protocol === 'https:' || (protocol === 'http:' && pageProtocol === 'http:');
  } catch {
    return false;
  }
}

/**
 * `POST /api/reservations/:id/checkout`, then redirect to the pay page. A failure (a 502 is retryable)
 * leaves the reservation as it was; `start` again clears the error and reuses the server's idempotency key.
 */
export function useCheckout(reservationId: string, redirect: Redirect = browserRedirect): CheckoutController {
  const { checkout } = useServices();
  const mutation = useMutation<void, Error>({
    mutationFn: async () => {
      const { redirectUrl } = await checkout.checkout(reservationId);
      if (!isWebRedirect(redirectUrl, window.location.protocol)) throw new ApiError(0, 'INTERNAL', 'Something went wrong');
      redirect(redirectUrl);
    },
  });
  const { reset, isSuccess } = mutation;
  // A ref, not the render's flags: two clicks in one tick see the same render.
  const busy = useRef(false);
  busy.current = mutation.isPending || mutation.isSuccess;
  // Back from the pay page (bfcache) or a redirect that never left: the button must work again.
  useEffect(() => {
    const onPageShow = (event: Event): void => {
      if ((event as PageTransitionEvent).persisted) reset();
    };
    const onVisible = (): void => {
      if (isSuccess && document.visibilityState === 'visible') reset();
    };
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [reset, isSuccess]);
  return {
    start: () => {
      if (busy.current) return;
      busy.current = true;
      mutation.mutate();
    },
    // Stay busy after success: the browser is leaving, so the button must not fire a second checkout.
    isPending: mutation.isPending || mutation.isSuccess,
    error: mutation.error instanceof ApiError ? mutation.error : mutation.error === null ? null : new ApiError(0, 'INTERNAL', 'Something went wrong'),
  };
}
