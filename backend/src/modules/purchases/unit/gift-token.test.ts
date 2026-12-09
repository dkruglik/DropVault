import { describe, expect, it } from 'vitest';
import { classifyClaimFailure, giftEmailBackoffSeconds, giftEmailBatchSize, hashGiftToken, newGiftToken } from '../domain/gift-token.js';

describe('gift token (D32)', () => {
  it('is 32 random bytes as 43 base64url characters, and only its SHA-256 hex is derived', () => {
    const token = newGiftToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    expect(hashGiftToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashGiftToken(token)).toBe(hashGiftToken(token));
    expect(hashGiftToken(token)).not.toContain(token);
    expect(newGiftToken()).not.toBe(token);
  });

  it('backs off 2^attempts seconds', () => {
    expect([1, 2, 3, 7].map(giftEmailBackoffSeconds)).toEqual([2, 4, 8, 128]);
  });
});

describe('giftEmailBatchSize', () => {
  it('leaves room in the lease for the sequential sends: floor(lease / timeout) - 1, at least 1', () => {
    expect(giftEmailBatchSize(30_000, 5000)).toBe(5);
    expect(giftEmailBatchSize(5000, 5000)).toBe(1);
    expect(giftEmailBatchSize(1000, 5000)).toBe(1);
  });
});

describe('classifyClaimFailure', () => {
  const at = new Date('2026-12-09T12:00:00Z');
  const state = { recipientId: 'me', claimedAt: null, revokedAt: null };

  it('answers NOT_FOUND for an unknown token or another player', () => {
    expect(classifyClaimFailure(null, 'me')).toBe('NOT_FOUND');
    expect(classifyClaimFailure({ ...state, recipientId: 'x' }, 'me')).toBe('NOT_FOUND');
  });

  it('prefers REVOKED, then ALREADY_CLAIMED, and otherwise EXPIRED', () => {
    expect(classifyClaimFailure({ ...state, revokedAt: at, claimedAt: at }, 'me')).toBe('REVOKED');
    expect(classifyClaimFailure({ ...state, claimedAt: at }, 'me')).toBe('ALREADY_CLAIMED');
    expect(classifyClaimFailure(state, 'me')).toBe('EXPIRED');
  });
});
