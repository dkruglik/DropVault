import { ApiError } from './api-client';

const MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: 'Wrong handle or password.',
  RATE_LIMITED: 'Too many attempts. Wait a minute and try again.',
  UNAUTHENTICATED: 'Please sign in to continue.',
  NOT_OPEN: 'This drop has not opened yet.',
  ENDED: 'This drop has ended.',
  PAUSED: 'This drop is paused for now.',
  SOLD_OUT: 'Not enough stock is left for that quantity.',
  SERIAL_TAKEN: 'Someone just took one of those serials. Pick another.',
  LIMIT_EXCEEDED: 'You have reached the purchase limit for this drop.',
  RECIPIENT_NOT_FOUND: 'No player has that handle.',
  RESERVATION_NOT_ACTIVE: 'This reservation is no longer active.',
  PROVIDER_UNAVAILABLE: 'The payment provider is unavailable. Try again in a moment.',
  NOT_REFUNDABLE: 'This order cannot be refunded in its current state. Reload to see its latest status.',
  NETWORK: 'Could not reach the server. Check your connection and try again.',
  NOT_FOUND: 'We could not find that.',
  VALIDATION_FAILED: 'Please check what you entered and try again.',
};

/** Plain-language text for any failed request; never shows raw server text for unexpected errors. */
export function describeError(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Something went wrong. Try again.';
  return MESSAGES[error.code] ?? 'Something went wrong. Try again.';
}

/** "Reference: <errorId>" for support, only when the server logged one. */
export function errorReference(error: unknown): string | null {
  return error instanceof ApiError && error.errorId !== undefined ? `Reference: ${error.errorId}` : null;
}
