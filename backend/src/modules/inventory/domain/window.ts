import { deriveDropState } from '../../catalog/index.js';

export type WindowRejection = 'NOT_OPEN' | 'ENDED' | 'PAUSED';

export interface ReservableWindow {
  readonly opensAt: Date;
  readonly endsAt: Date;
  readonly paused: boolean;
}

/**
 * Why a reservation cannot start now (REQ-6), or null when the window is open. The drop state comes
 * from the catalog's single derivation (D29); stock is ignored here, so a sold-out drop is not rejected by it.
 */
export function windowRejection(now: Date, offer: ReservableWindow): WindowRejection | null {
  const state = deriveDropState(now, offer, 1);
  if (state === 'ended') return 'ENDED';
  if (state === 'upcoming') return 'NOT_OPEN';
  return offer.paused ? 'PAUSED' : null;
}
