import { describe, expect, it } from 'vitest';
import { GiftTokenParamsSchema, PurchasesQuerySchema, ReceiptIdParamsSchema } from './purchases.js';

describe('purchase contracts', () => {
  it('accepts a 22-char receipt id and a 43-char token, nothing else', () => {
    expect(ReceiptIdParamsSchema.safeParse({ id: 'A'.repeat(22) }).success).toBe(true);
    expect(ReceiptIdParamsSchema.safeParse({ id: 'A'.repeat(21) }).success).toBe(false);
    expect(GiftTokenParamsSchema.safeParse({ token: 'a_-'.repeat(14) + 'a' }).success).toBe(true);
    expect(GiftTokenParamsSchema.safeParse({ token: 'a'.repeat(42) }).success).toBe(false);
    expect(GiftTokenParamsSchema.safeParse({ token: `${'a'.repeat(42)}=` }).success).toBe(false);
  });

  it('bounds the page size at 100', () => {
    expect(PurchasesQuerySchema.parse({})).toEqual({ page: 1, pageSize: 50 });
    expect(PurchasesQuerySchema.safeParse({ pageSize: '101' }).success).toBe(false);
  });
});
