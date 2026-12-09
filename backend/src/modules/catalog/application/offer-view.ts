import { deriveDropState, type DropState } from '../domain/drop-state.js';
import type { CatalogLogger, OfferMetadata } from './ports.js';

/** Metadata joined with fresh stock and the state derived at `now` (D29). */
export interface OfferView extends OfferMetadata {
  readonly state: DropState;
  readonly remaining: number;
}

export function toOfferView(meta: OfferMetadata, available: number | undefined, now: Date): OfferView {
  const remaining = available ?? 0;
  return { ...meta, remaining, state: deriveDropState(now, meta, remaining) };
}

/** Joins rows with their stock; a missing stock row is logged by offer id and counts as 0 remaining. */
export function toOfferViews(
  rows: readonly OfferMetadata[], stock: ReadonlyMap<string, number>, now: Date, log: CatalogLogger,
): OfferView[] {
  return rows.map((row) => {
    const available = stock.get(row.id);
    if (available === undefined) log.warn({ offerId: row.id }, 'offer has no stock row');
    return toOfferView(row, available, now);
  });
}
