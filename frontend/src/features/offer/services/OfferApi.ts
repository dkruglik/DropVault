import {
  OfferResponseSchema,
  ReservationResponseSchema,
  ReserveResponseSchema,
  StockResponseSchema,
  UnitsResponseSchema,
  type OfferResponse,
  type ReservationResponse,
  type ReserveRequest,
  type ReserveResponse,
  type StockResponse,
  type UnitsResponse,
} from '@dropvault/shared';
import type { ApiClient } from '../../../shared/lib/api-client';

export class OfferApi {
  constructor(private readonly client: ApiClient) {}

  getOffer(id: string): Promise<OfferResponse> {
    return this.client.get(`/api/offers/${encodeURIComponent(id)}`, OfferResponseSchema);
  }

  stock(offerId: string): Promise<StockResponse> {
    return this.client.get(`/api/offers/${encodeURIComponent(offerId)}/stock`, StockResponseSchema);
  }

  units(offerId: string): Promise<UnitsResponse> {
    return this.client.get(`/api/offers/${encodeURIComponent(offerId)}/units`, UnitsResponseSchema);
  }

  reserve(request: ReserveRequest): Promise<ReserveResponse> {
    return this.client.post('/api/reservations', request, ReserveResponseSchema);
  }

  getReservation(id: string): Promise<ReservationResponse> {
    return this.client.get(`/api/reservations/${encodeURIComponent(id)}`, ReservationResponseSchema);
  }

  cancelReservation(id: string): Promise<void> {
    return this.client.delete(`/api/reservations/${encodeURIComponent(id)}`);
  }
}
