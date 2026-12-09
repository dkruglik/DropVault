import { describe, expect, it } from 'vitest';
import { ReserveRequestSchema } from './inventory.js';

const offerId = '3f1c0d52-6f0e-4d49-8f43-0d1f2f6c9a11';

describe('ReserveRequestSchema', () => {
  it('accepts a pooled request and a gift', () => {
    expect(ReserveRequestSchema.safeParse({ offerId, quantity: 2 }).success).toBe(true);
    expect(ReserveRequestSchema.safeParse({ offerId, quantity: 1, recipientHandle: 'player2' }).success).toBe(true);
  });

  it('bounds the quantity to 1-10', () => {
    for (const quantity of [0, 11, 1.5]) {
      expect(ReserveRequestSchema.safeParse({ offerId, quantity }).success).toBe(false);
    }
  });

  it('needs serials to match the quantity and be distinct', () => {
    expect(ReserveRequestSchema.safeParse({ offerId, quantity: 2, serials: [2, 3] }).success).toBe(true);
    expect(ReserveRequestSchema.safeParse({ offerId, quantity: 2, serials: [2] }).success).toBe(false);
    expect(ReserveRequestSchema.safeParse({ offerId, quantity: 2, serials: [3, 3] }).success).toBe(false);
    expect(ReserveRequestSchema.safeParse({ offerId, quantity: 1, serials: [1001] }).success).toBe(false);
  });

  it('rejects unknown fields, so no expiry can be supplied (REQ-12)', () => {
    expect(ReserveRequestSchema.safeParse({ offerId, quantity: 1, expiresAt: '2030-01-01T00:00:00Z' }).success).toBe(false);
  });
});
