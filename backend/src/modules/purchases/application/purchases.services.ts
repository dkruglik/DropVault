import { NotFoundError } from '../../../shared/errors/index.js';
import type { PurchaseReader, PurchaseRecord, ReceiptRecord, Viewer } from './ports.js';

/** REQ-23: the logged-in player's purchases, newest first. */
export class ListPurchasesService {
  constructor(private readonly reader: PurchaseReader) {}

  async list(playerId: string, page: number, pageSize: number): Promise<{ purchases: PurchaseRecord[]; hasMore: boolean }> {
    const rows = await this.reader.list(playerId, pageSize + 1, (page - 1) * pageSize);
    return { purchases: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
  }
}

/** REQ-24/27: a receipt is readable by its beneficiary, its buyer or an admin; 404 otherwise. */
export class GetReceiptService {
  constructor(private readonly reader: PurchaseReader) {}

  async get(receiptId: string, viewer: Viewer): Promise<ReceiptRecord> {
    const receipt = await this.reader.findReceipt(receiptId, viewer);
    if (receipt === null) throw new NotFoundError();
    return receipt;
  }
}
