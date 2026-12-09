import { describe, expect, it } from 'vitest';
import { deriveDropState } from '../domain/drop-state.js';

const OPENS = new Date('2026-12-09T12:00:00Z');
const ENDS = new Date('2026-12-09T13:00:00Z');
const window = { opensAt: OPENS, endsAt: ENDS };
const at = (iso: string): Date => new Date(iso);

describe('deriveDropState (D29)', () => {
  it('is upcoming strictly before opens_at', () => {
    expect(deriveDropState(at('2026-12-09T11:59:59.999Z'), window, 5)).toBe('upcoming');
  });

  it('is live exactly at opens_at', () => {
    expect(deriveDropState(OPENS, window, 5)).toBe('live');
  });

  it('is ended exactly at ends_at', () => {
    expect(deriveDropState(ENDS, window, 5)).toBe('ended');
  });

  it('is live just before ends_at', () => {
    expect(deriveDropState(at('2026-12-09T12:59:59.999Z'), window, 1)).toBe('live');
  });

  it('is sold_out inside the window when nothing is available', () => {
    expect(deriveDropState(at('2026-12-09T12:30:00Z'), window, 0)).toBe('sold_out');
  });

  it('is upcoming, not sold_out, before opening even with no stock', () => {
    expect(deriveDropState(at('2026-12-09T11:00:00Z'), window, 0)).toBe('upcoming');
  });

  it('is ended, not sold_out, after the end even with no stock', () => {
    expect(deriveDropState(at('2026-12-09T14:00:00Z'), window, 0)).toBe('ended');
  });

  it('returns to live when holds expire and stock comes back', () => {
    const now = at('2026-12-09T12:30:00Z');
    expect(deriveDropState(now, window, 0)).toBe('sold_out');
    expect(deriveDropState(now, window, 2)).toBe('live');
  });
});
