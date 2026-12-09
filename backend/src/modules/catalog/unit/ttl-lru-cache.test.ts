import { describe, expect, it } from 'vitest';
import { FakeClock } from '../../../shared/clock/index.js';
import { TtlLruCache } from '../infrastructure/ttl-lru-cache.js';

const clock = (): FakeClock => new FakeClock(new Date('2026-12-09T12:00:00Z'));

describe('TtlLruCache (D7)', () => {
  it('returns a stored value until the TTL elapses', () => {
    const c = clock();
    const cache = new TtlLruCache<number>(c, 30_000, 200);
    cache.set('a', 1);
    c.advance(29_999);
    expect(cache.get('a')).toBe(1);
    c.advance(1);
    expect(cache.get('a')).toBeUndefined();
  });

  it('evicts the least recently used key beyond the maximum', () => {
    const cache = new TtlLruCache<number>(clock(), 30_000, 2);
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.get('a')).toBe(1);
    cache.set('c', 3);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
  });

  it('clear() drops every entry', () => {
    const cache = new TtlLruCache<number>(clock(), 30_000, 200);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.clear();
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('b')).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('overwriting a key refreshes its TTL and keeps one entry', () => {
    const c = clock();
    const cache = new TtlLruCache<number>(c, 30_000, 200);
    cache.set('a', 1);
    c.advance(20_000);
    cache.set('a', 2);
    c.advance(20_000);
    expect(cache.get('a')).toBe(2);
    expect(cache.size).toBe(1);
  });
});
