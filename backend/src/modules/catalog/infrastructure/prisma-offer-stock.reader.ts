import type { PrismaClient } from '../../../shared/db/prisma-client.js';
import type { OfferStockReader } from '../application/ports.js';

/** Reads the live counters on every call; stock is never cached (D7). */
export class PrismaOfferStockReader implements OfferStockReader {
  constructor(private readonly prisma: PrismaClient) {}

  async availableByOfferIds(ids: readonly string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.offerStock.findMany({
      where: { offerId: { in: [...ids] } },
      select: { offerId: true, available: true },
    });
    return new Map(rows.map((r) => [r.offerId, r.available]));
  }
}
