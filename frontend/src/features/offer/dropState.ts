import type { DropStateName, OfferDto, StockResponse } from '@dropvault/shared';

/** Fresh stock can flip live ↔ sold out between list refreshes (D29: sold_out returns to live when holds expire). */
export function displayState(offer: OfferDto, stock: StockResponse | undefined): DropStateName {
  if (stock === undefined) return offer.state;
  if (offer.state === 'live' && stock.available === 0) return 'sold_out';
  if (offer.state === 'sold_out' && stock.available > 0) return 'live';
  return offer.state;
}

export const STATE_LABEL: Record<DropStateName, string> = {
  upcoming: 'Upcoming',
  live: 'Live',
  sold_out: 'Sold out',
  ended: 'Ended',
};

export function formatPrice(minor: number, currency: string): string {
  return new Intl.NumberFormat('en', { style: 'currency', currency }).format(minor / 100);
}
