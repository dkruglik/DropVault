import { describe, expect, it } from 'vitest';
import { FakeClock, SystemClock, type Clock } from './index.js';

describe('SystemClock', () => {
  it('returns the current time', () => {
    const before = Date.now();
    const now: Clock = new SystemClock();
    const t = now.now().getTime();
    expect(t).toBeGreaterThanOrEqual(before);
    expect(t).toBeLessThanOrEqual(Date.now());
  });

  it('returns a fresh Date each call', () => {
    const clock = new SystemClock();
    expect(clock.now()).not.toBe(clock.now());
  });
});

describe('FakeClock', () => {
  it('starts at the given instant and does not move by itself', () => {
    const clock = new FakeClock(new Date('2026-01-01T00:00:00Z'));
    expect(clock.now().toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(clock.now().toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('advances by milliseconds', () => {
    const clock = new FakeClock(new Date('2026-01-01T00:00:00Z'));
    clock.advance(7 * 60_000);
    expect(clock.now().toISOString()).toBe('2026-01-01T00:07:00.000Z');
  });

  it('can be set to an instant', () => {
    const clock = new FakeClock(new Date('2026-01-01T00:00:00Z'));
    clock.set(new Date('2027-05-05T05:05:05Z'));
    expect(clock.now().toISOString()).toBe('2027-05-05T05:05:05.000Z');
  });

  it('hands out copies so callers cannot mutate the clock', () => {
    const clock = new FakeClock(new Date('2026-01-01T00:00:00Z'));
    clock.now().setFullYear(1999);
    expect(clock.now().getUTCFullYear()).toBe(2026);
  });
});
