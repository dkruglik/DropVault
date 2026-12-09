import type { ApiResult, PlayerClient } from './client.js';
import { config } from './env.js';
import { pollUntil } from './wait.js';

type EventType = 'payment.succeeded' | 'payment.failed';

/** Asks mock-pay (dev key) to deliver signed webhooks for a session; mock-pay signs and POSTs them to the backend. */
export async function deliverEvents(sessionId: string, events: EventType[], repeat = 1): Promise<void> {
  const res = await fetch(`${config.mockpayInternalUrl}/dev/sessions/${sessionId}/deliver`, {
    method: 'POST',
    headers: { authorization: `Bearer ${config.mockpayDevKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ events: events.map((type) => ({ type })), repeat }),
  });
  if (res.status !== 202) throw new Error(`mock-pay deliver answered ${res.status}`);
}

export interface Checkout {
  readonly orderId: string;
  readonly sessionId: string;
}

/** Checkout of a reservation; the provider session id is the last segment of the pay-page URL. */
export async function checkout(player: PlayerClient, reservationId: string): Promise<Checkout> {
  const res = await player.post(`/api/reservations/${reservationId}/checkout`);
  if (res.status !== 200) throw new Error(`checkout answered ${res.status}`);
  const body = res.body as { orderId: string; redirectUrl: string };
  return { orderId: body.orderId, sessionId: body.redirectUrl.split('/').pop() ?? '' };
}

export interface Attempt {
  readonly reserve: ApiResult;
  readonly order?: Checkout;
}

/** Reserve; when it succeeds, check out and pay (a `payment.succeeded` webhook through mock-pay). */
export async function reserveAndPay(
  player: PlayerClient, offerId: string, serials?: number[],
): Promise<Attempt> {
  const reserve = await player.post('/api/reservations', { offerId, quantity: 1, ...(serials === undefined ? {} : { serials }) });
  if (reserve.status !== 201) return { reserve };
  const order = await checkout(player, (reserve.body as { reservationId: string }).reservationId);
  await deliverEvents(order.sessionId, ['payment.succeeded']);
  return { reserve, order };
}

/** Polls `GET /api/orders/:id` until no listed order is `pending_payment` (deadline-bounded); returns the statuses. */
export async function settleOrders(
  orders: readonly { player: PlayerClient; orderId: string }[], deadlineMs = 90_000,
): Promise<Record<string, number>> {
  return pollUntil('every order to leave pending_payment', async () => {
    const statuses = await Promise.all(orders.map(async (o) => {
      const res = await o.player.get(`/api/orders/${o.orderId}`);
      return (res.body as { order: { status: string } }).order.status;
    }));
    if (statuses.includes('pending_payment')) return undefined;
    const counts: Record<string, number> = {};
    for (const s of statuses) counts[s] = (counts[s] ?? 0) + 1;
    return counts;
  }, deadlineMs, 250);
}

export function countBy(values: readonly (string | number | undefined)[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const v of values) counts[String(v)] = (counts[String(v)] ?? 0) + 1;
  return counts;
}
