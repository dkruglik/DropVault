import { describe, expect, it } from 'vitest';
import { exceedsLimit } from '../domain/limit.js';
import { windowRejection } from '../domain/window.js';

const window = { opensAt: new Date('2026-12-09T12:00:00Z'), endsAt: new Date('2026-12-09T13:00:00Z'), paused: false };

describe('windowRejection', () => {
  it('is open from opens_at (inclusive) until ends_at (exclusive)', () => {
    expect(windowRejection(window.opensAt, window)).toBeNull();
    expect(windowRejection(new Date(window.opensAt.getTime() - 1), window)).toBe('NOT_OPEN');
    expect(windowRejection(new Date(window.endsAt.getTime() - 1), window)).toBeNull();
    expect(windowRejection(window.endsAt, window)).toBe('ENDED');
  });

  it('rejects a paused drop inside the window, and ended wins over paused', () => {
    expect(windowRejection(window.opensAt, { ...window, paused: true })).toBe('PAUSED');
    expect(windowRejection(window.endsAt, { ...window, paused: true })).toBe('ENDED');
  });
});

describe('exceedsLimit', () => {
  it('allows reaching the limit exactly', () => {
    expect(exceedsLimit(1, 1, 2)).toBe(false);
    expect(exceedsLimit(1, 2, 2)).toBe(true);
    expect(exceedsLimit(0, 3, 2)).toBe(true);
  });
});
