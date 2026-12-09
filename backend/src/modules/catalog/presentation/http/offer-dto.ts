import type { OfferDto } from '@dropvault/shared';
import type { OfferView } from '../../application/offer-view.js';

export function toOfferDto(view: OfferView): OfferDto {
  return {
    id: view.id,
    game: view.game,
    title: view.title,
    category: view.category,
    priceMinor: view.priceMinor,
    currency: view.currency,
    stockType: view.stockType,
    totalUnits: view.totalUnits,
    perPlayerLimit: view.perPlayerLimit,
    opensAt: view.opensAt.toISOString(),
    endsAt: view.endsAt.toISOString(),
    state: view.state,
    paused: view.paused,
    remaining: view.remaining,
  };
}
