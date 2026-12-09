import {
  ClaimGiftResponseSchema,
  MyPurchasesResponseSchema,
  ReceiptResponseSchema,
  type ClaimGiftResponse,
  type MyPurchasesResponse,
  type ReceiptResponse,
} from '@dropvault/shared';
import type { ApiClient } from '../../../shared/lib/api-client';

export class PurchasesApi {
  constructor(private readonly client: ApiClient) {}

  list(page: number, pageSize: number): Promise<MyPurchasesResponse> {
    return this.client.get(`/api/me/purchases?page=${page}&pageSize=${pageSize}`, MyPurchasesResponseSchema);
  }

  receipt(id: string): Promise<ReceiptResponse> {
    return this.client.get(`/api/receipts/${encodeURIComponent(id)}`, ReceiptResponseSchema);
  }

  /** POST only, never on page load: mail scanners prefetch links (D32). The token is the secret; it is never logged. */
  claim(token: string): Promise<ClaimGiftResponse> {
    return this.client.post(`/api/gifts/claim/${encodeURIComponent(token)}`, undefined, ClaimGiftResponseSchema);
  }
}
