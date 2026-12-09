import type { DropStateName } from '@dropvault/shared';

export type DropState = DropStateName;

export interface DropWindow {
  readonly opensAt: Date;
  readonly endsAt: Date;
}

/**
 * D29: `ended` if now >= ends_at; `upcoming` if now < opens_at; `sold_out` if nothing is available; else `live`.
 * Paused is a separate flag (D21), not a state.
 */
export function deriveDropState(now: Date, window: DropWindow, available: number): DropState {
  const t = now.getTime();
  if (t >= window.endsAt.getTime()) return 'ended';
  if (t < window.opensAt.getTime()) return 'upcoming';
  return available === 0 ? 'sold_out' : 'live';
}
