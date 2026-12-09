import { ApiError } from '../../../shared/lib/api-client';
import { STOCK_POLL_MS } from '../../../shared/lib/polling';

/** A 401 or 403 will not fix itself: stop polling instead of hammering the server every 2 s. */
export function isAuthFailure(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 401 || error.status === 403);
}

/**
 * Poll every 2 s while the tab is visible and `keep(data)` holds. Network and 5xx errors keep the normal
 * interval (the next tick is the retry); an auth failure stops it.
 */
export function pollEvery<TData>(visible: boolean, keep: (data: TData | undefined) => boolean = () => true) {
  return (query: { state: { error: Error | null; data: TData | undefined } }): number | false =>
    visible && !isAuthFailure(query.state.error) && keep(query.state.data) ? STOCK_POLL_MS : false;
}
