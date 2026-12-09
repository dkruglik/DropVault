import type { OfferCategory, OfferSort } from '@dropvault/shared';
import type { DropWindow } from '../domain/drop-state.js';

export type { OfferCategory, OfferSort };

/** The non-stock filters (D7): everything that can be answered from `offers` alone. */
export interface MetadataFilter {
  readonly q?: string;
  readonly gameIds?: readonly number[];
  readonly category?: OfferCategory;
  readonly priceMin?: number;
  readonly priceMax?: number;
  /** Inclusive. */
  readonly opensFrom?: Date;
  /** Exclusive. */
  readonly opensTo?: Date;
  readonly sort: OfferSort;
}

export interface GameInfo {
  readonly id: number;
  readonly slug: string;
  readonly name: string;
}

/** Static offer data: never contains stock or state. */
export interface OfferMetadata extends DropWindow {
  readonly id: string;
  readonly game: GameInfo;
  readonly title: string;
  readonly category: OfferCategory;
  readonly priceMinor: number;
  readonly currency: string;
  readonly stockType: 'pooled' | 'numbered';
  readonly totalUnits: number;
  readonly perPlayerLimit: number;
  readonly paused: boolean;
}

export interface OfferMetadataRepository {
  /** Every matching row in `filter.sort` order, ties by id; no page. */
  findMatching(filter: MetadataFilter): Promise<OfferMetadata[]>;
  findById(id: string): Promise<OfferMetadata | null>;
}

export interface OfferStockReader {
  /** `available` per offer id; an offer with no stock row is absent from the map. */
  availableByOfferIds(ids: readonly string[]): Promise<Map<string, number>>;
}

export interface GameRepository {
  findAll(): Promise<GameInfo[]>;
}

export interface MetadataCache<V> {
  /** Bumped by every `clear()`; a load stores its result only if the version is unchanged since it started. */
  readonly version: number;
  get(key: string): V | undefined;
  /** Ignored when `loadedAtVersion` is given and differs from `version` (the load began before an invalidation). */
  set(key: string, value: V, loadedAtVersion?: number): void;
  clear(): void;
}

/** The slice of a logger the catalog needs (pino's `warn(obj, msg)`). */
export interface CatalogLogger {
  warn(obj: object, msg: string): void;
}
