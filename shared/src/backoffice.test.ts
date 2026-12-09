import { describe, expect, it } from 'vitest';
import { AdminOrdersQuerySchema, CreateDropRequestSchema } from './backoffice.js';

const valid = {
  gameId: 1, title: 'Drop', category: 'skin', stockType: 'numbered', totalUnits: 1000, priceMinor: 500, perPlayerLimit: 2,
  opensAt: '2026-12-09T12:00:00Z', endsAt: '2026-12-09T13:00:00Z',
};
const ok = (over: Record<string, unknown>): boolean => CreateDropRequestSchema.safeParse({ ...valid, ...over }).success;

describe('CreateDropRequestSchema', () => {
  it('accepts a numbered drop of 1000 and a pooled one of 100000', () => {
    expect(ok({})).toBe(true);
    expect(ok({ stockType: 'pooled', totalUnits: 100_000 })).toBe(true);
  });

  it('rejects a numbered drop above 1000 and a pooled one above 100000', () => {
    expect(ok({ totalUnits: 1001 })).toBe(false);
    expect(ok({ stockType: 'pooled', totalUnits: 100_001 })).toBe(false);
  });

  it('rejects price 0, limit 0, zero units, an empty window, a reversed window and unknown keys', () => {
    expect(ok({ priceMinor: 0 })).toBe(false);
    expect(ok({ perPlayerLimit: 0 })).toBe(false);
    expect(ok({ totalUnits: 0 })).toBe(false);
    expect(ok({ endsAt: valid.opensAt })).toBe(false);
    expect(ok({ endsAt: '2026-12-09T11:00:00Z' })).toBe(false);
    expect(ok({ paused: true })).toBe(false);
  });
});

describe('AdminOrdersQuerySchema', () => {
  it('bounds the offset: page 1000 passes, 1001 is rejected', () => {
    expect(AdminOrdersQuerySchema.safeParse({ page: '1000', pageSize: '100' }).success).toBe(true);
    expect(AdminOrdersQuerySchema.safeParse({ page: '1001' }).success).toBe(false);
  });

  it('accepts the refund_failed filter and rejects an unknown status', () => {
    expect(AdminOrdersQuerySchema.parse({ status: 'refund_failed' })).toMatchObject({ status: 'refund_failed', page: 1 });
    expect(AdminOrdersQuerySchema.safeParse({ status: 'bogus' }).success).toBe(false);
  });
});
