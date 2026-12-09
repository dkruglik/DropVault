import { GamesResponseSchema, OffersResponseSchema, type GamesResponse, type OffersResponse } from '@dropvault/shared';
import type { ApiClient } from '../../../shared/lib/api-client';

export class CatalogApi {
  constructor(private readonly client: ApiClient) {}

  games(): Promise<GamesResponse> {
    return this.client.get('/api/games', GamesResponseSchema);
  }

  /** `search` is the already-normalised query string from `toSearchParams`. */
  offers(search: string): Promise<OffersResponse> {
    return this.client.get(`/api/offers${search === '' ? '' : `?${search}`}`, OffersResponseSchema);
  }
}
