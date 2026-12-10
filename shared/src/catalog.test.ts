import { describe, expect, it } from 'vitest';
import { OffersQuerySchema } from './catalog.js';

describe('OffersQuerySchema', () => {
  it('applies defaults', () => {
    const q = OffersQuerySchema.parse({});
    expect(q).toMatchObject({ page: 1, pageSize: 20, sort: 'opens_at_asc' });
  });

  it('accepts repeated and comma-separated gameIds', () => {
    expect(OffersQuerySchema.parse({ gameIds: ['1', '2'] }).gameIds).toEqual([1, 2]);
    expect(OffersQuerySchema.parse({ gameIds: '1,2' }).gameIds).toEqual([1, 2]);
  });

  it('accepts the bracketed gameIds[] form', () => {
    expect(OffersQuerySchema.parse({ 'gameIds[]': ['1', '2'] }).gameIds).toEqual([1, 2]);
    expect(OffersQuerySchema.parse({ 'gameIds[]': '3' }).gameIds).toEqual([3]);
  });

  it('rejects control characters inside q, which the database cannot store, and keeps spaces', () => {
    for (const c of ['\u0000', '\u0007', '\t', '\u007f', '\u0085']) {
      expect(OffersQuerySchema.safeParse({ q: `a${c}b` }).success).toBe(false);
    }
    expect(OffersQuerySchema.parse({ q: ' gold pack ' }).q).toBe('gold pack');
  });

  it('trims leading and trailing whitespace, a tab or newline included, before checking for control characters', () => {
    expect(OffersQuerySchema.parse({ q: 'gold\n' }).q).toBe('gold');
    expect(OffersQuerySchema.parse({ q: '\tgold' }).q).toBe('gold');
  });

  it('rejects unknown keys so a typo cannot return an unfiltered catalog', () => {
    expect(OffersQuerySchema.safeParse({ gameId: '1' }).success).toBe(false);
  });

  it('treats blank values as not given', () => {
    const q = OffersQuerySchema.parse({ q: '', category: '', priceMin: '', gameIds: '' });
    expect(q.q).toBeUndefined();
    expect(q.category).toBeUndefined();
    expect(q.priceMin).toBeUndefined();
    expect(q.gameIds).toEqual([]);
  });

  it.each([
    ['priceMin above priceMax', { priceMin: '500', priceMax: '100' }],
    ['opensFrom after opensTo', { opensFrom: '2026-12-09T13:00:00Z', opensTo: '2026-12-09T12:00:00Z' }],
    ['pageSize over 100', { pageSize: '101' }],
    ['page 0', { page: '0' }],
    ['search over 100 chars', { q: 'x'.repeat(101) }],
    ['unknown category', { category: 'hat' }],
    ['unknown state', { state: 'paused' }],
    ['bad date', { opensFrom: 'yesterday' }],
    ['negative price', { priceMin: '-1' }],
  ])('rejects %s', (_name, input) => {
    expect(OffersQuerySchema.safeParse(input).success).toBe(false);
  });
});
