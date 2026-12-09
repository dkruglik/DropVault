import {
  CheckoutResponseSchema,
  OrderResponseSchema,
  type CheckoutResponse,
  type OrderResponse,
} from '@dropvault/shared';
import type { ApiClient } from '../../../shared/lib/api-client';

export class CheckoutApi {
  constructor(private readonly client: ApiClient) {}

  /** Retrying while the hold is active is safe: the server reuses the idempotency key. */
  checkout(reservationId: string): Promise<CheckoutResponse> {
    return this.client.post(`/api/reservations/${encodeURIComponent(reservationId)}/checkout`, undefined, CheckoutResponseSchema);
  }

  getOrder(orderId: string): Promise<OrderResponse> {
    return this.client.get(`/api/orders/${encodeURIComponent(orderId)}`, OrderResponseSchema);
  }
}
