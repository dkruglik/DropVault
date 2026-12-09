import type { Clock } from '../../../shared/clock/index.js';
import { NotFoundError } from '../../../shared/errors/index.js';
import { toOfferViews, type OfferView } from './offer-view.js';
import type { CatalogLogger, OfferMetadataRepository, OfferStockReader } from './ports.js';

export class GetOfferService {
  constructor(
    private readonly metadata: OfferMetadataRepository,
    private readonly stock: OfferStockReader,
    private readonly clock: Clock,
    private readonly log: CatalogLogger,
  ) {}

  async get(id: string): Promise<{ offer: OfferView; serverNow: Date }> {
    const meta = await this.metadata.findById(id);
    if (meta === null) throw new NotFoundError('Offer not found');
    const now = this.clock.now();
    const stock = await this.stock.availableByOfferIds([id]);
    return { offer: toOfferViews([meta], stock, now, this.log)[0]!, serverNow: now };
  }
}
