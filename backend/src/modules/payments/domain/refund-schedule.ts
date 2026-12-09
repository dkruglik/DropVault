/** After this many failed attempts (about 2.5 min of backoff) the order becomes `refund_failed` (F6). */
export const MAX_REFUND_ATTEMPTS = 6;

/** Delay before the next try after the `attempts`-th failure: 5, 10, 20, 40, 60, 60 s. */
export function refundBackoffSeconds(attempts: number): number {
  return Math.min(5 * 2 ** (attempts - 1), 60);
}

/**
 * Rows one refund run may claim: the provider calls run one after another, each up to `timeoutMs`,
 * so the whole batch must finish before the lease on its rows ends (D43).
 */
export function refundBatchSize(leaseMs: number, timeoutMs: number): number {
  return Math.max(1, Math.floor(leaseMs / timeoutMs) - 1);
}
