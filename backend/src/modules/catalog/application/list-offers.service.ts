import type { Clock } from '../../../shared/clock/index.js';
import type { DropState } from '../domain/drop-state.js';
import { toOfferViews, type OfferView } from './offer-view.js';
import type { CatalogLogger, MetadataCache, MetadataFilter, OfferMetadata, OfferMetadataRepository, OfferStockReader } from './ports.js';

export interface ListOffersInput extends MetadataFilter {
  readonly state?: DropState;
  readonly page: number;
  readonly pageSize: number;
}

export interface ListOffersResult {
  readonly items: readonly OfferView[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly serverNow: Date;
}

/** The cache key: the normalised non-stock filter, never `state`, `page` or `pageSize` (D7). */
export function metadataCacheKey(filter: MetadataFilter): string {
  return JSON.stringify([
    filter.q ?? null,
    filter.gameIds === undefined || filter.gameIds.length === 0 ? null : [...new Set(filter.gameIds)].sort((a, b) => a - b),
    filter.category ?? null,
    filter.priceMin ?? null,
    filter.priceMax ?? null,
    filter.opensFrom?.getTime() ?? null,
    filter.opensTo?.getTime() ?? null,
    filter.sort,
  ]);
}

/** D7: cached ordered metadata, then per request fresh stock, derived state, state filter and page. */
export class ListOffersService {
  private readonly inFlight = new Map<string, { readonly version: number; readonly query: Promise<readonly OfferMetadata[]> }>();

  constructor(
    private readonly metadata: OfferMetadataRepository,
    private readonly stock: OfferStockReader,
    private readonly cache: MetadataCache<readonly OfferMetadata[]>,
    private readonly clock: Clock,
    private readonly log: CatalogLogger,
  ) {}

  async list(input: ListOffersInput): Promise<ListOffersResult> {
    const { state, page, pageSize, ...filter } = input;
    const rows = await this.matching(filter);
    const now = this.clock.now();
    const start = (page - 1) * pageSize;
    if (state === undefined) {
      const slice = rows.slice(start, start + pageSize);
      const stock = await this.stock.availableByOfferIds(slice.map((r) => r.id));
      return { items: toOfferViews(slice, stock, now, this.log), total: rows.length, page, pageSize, serverNow: now };
    }
    const stock = await this.stock.availableByOfferIds(rows.map((r) => r.id));
    const views = toOfferViews(rows, stock, now, this.log).filter((v) => v.state === state);
    return { items: views.slice(start, start + pageSize), total: views.length, page, pageSize, serverNow: now };
  }

  /** Cached rows, or one shared query for concurrent misses on the same key (single-flight). */
  private matching(filter: MetadataFilter): Promise<readonly OfferMetadata[]> {
    const key = metadataCacheKey(filter);
    const hit = this.cache.get(key);
    if (hit !== undefined) return Promise.resolve(hit);
    const version = this.cache.version;
    const pending = this.inFlight.get(key);
    if (pending?.version === version) return pending.query;
    const query = this.metadata.findMatching(filter).then((rows) => {
      this.cache.set(key, rows, version);
      return rows;
    });
    const entry = { version, query };
    this.inFlight.set(key, entry);
    const forget = (): void => {
      if (this.inFlight.get(key) === entry) this.inFlight.delete(key);
    };
    query.then(forget, forget);
    return query;
  }
}
