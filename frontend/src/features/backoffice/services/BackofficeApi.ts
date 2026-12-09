import {
  AdminDropResponseSchema,
  AdminDropsResponseSchema,
  AdminOrderResponseSchema,
  AdminOrdersResponseSchema,
  KpiResponseSchema,
  PauseResponseSchema,
  type AdminDropResponse,
  type AdminDropsResponse,
  type AdminOrderResponse,
  type AdminOrdersResponse,
  type CreateDropRequest,
  type KpiResponse,
  type OrderStatus,
  type PauseResponse,
} from '@dropvault/shared';
import type { ApiClient } from '../../../shared/lib/api-client';

export interface OrdersFilter {
  offerId?: string;
  status?: OrderStatus;
  page: number;
  pageSize: number;
}

/** Every call is admin-only on the server (REQ-31); the UI guard is a convenience. */
export class BackofficeApi {
  constructor(private readonly client: ApiClient) {}

  createDrop(request: CreateDropRequest): Promise<AdminDropResponse> {
    return this.client.post('/api/admin/drops', request, AdminDropResponseSchema);
  }

  drops(page: number, pageSize: number): Promise<AdminDropsResponse> {
    return this.client.get(`/api/admin/drops?page=${page}&pageSize=${pageSize}`, AdminDropsResponseSchema);
  }

  pause(id: string): Promise<PauseResponse> {
    return this.client.post(`/api/admin/drops/${encodeURIComponent(id)}/pause`, undefined, PauseResponseSchema);
  }

  resume(id: string): Promise<PauseResponse> {
    return this.client.post(`/api/admin/drops/${encodeURIComponent(id)}/resume`, undefined, PauseResponseSchema);
  }

  orders(filter: OrdersFilter): Promise<AdminOrdersResponse> {
    const params = new URLSearchParams({ page: String(filter.page), pageSize: String(filter.pageSize) });
    if (filter.offerId !== undefined) params.set('offerId', filter.offerId);
    if (filter.status !== undefined) params.set('status', filter.status);
    return this.client.get(`/api/admin/orders?${params.toString()}`, AdminOrdersResponseSchema);
  }

  order(id: string): Promise<AdminOrderResponse> {
    return this.client.get(`/api/admin/orders/${encodeURIComponent(id)}`, AdminOrderResponseSchema);
  }

  refund(id: string): Promise<AdminOrderResponse> {
    return this.client.post(`/api/admin/orders/${encodeURIComponent(id)}/refund`, undefined, AdminOrderResponseSchema);
  }

  retryRefund(id: string): Promise<AdminOrderResponse> {
    return this.client.post(`/api/admin/orders/${encodeURIComponent(id)}/refund-retry`, undefined, AdminOrderResponseSchema);
  }

  kpi(): Promise<KpiResponse> {
    return this.client.get('/api/admin/kpi', KpiResponseSchema);
  }
}
