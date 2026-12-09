import { describe, expect, it } from 'vitest';
import { MAX_REFUND_ATTEMPTS, refundBackoffSeconds, refundBatchSize } from '../domain/refund-schedule.js';

describe('refund backoff (F6)', () => {
  it('doubles from 5 s and is capped at 60 s', () => {
    expect([1, 2, 3, 4, 5, 6].map(refundBackoffSeconds)).toEqual([5, 10, 20, 40, 60, 60]);
  });

  it('gives up after 6 attempts', () => {
    expect(MAX_REFUND_ATTEMPTS).toBe(6);
  });
});

describe('refundBatchSize (the batch must finish inside the lease)', () => {
  it('is floor(lease / provider timeout) - 1, at least 1', () => {
    expect(refundBatchSize(30_000, 5000)).toBe(5);
    expect(refundBatchSize(60_000, 5000)).toBe(11);
    expect(refundBatchSize(10_000, 5000)).toBe(1);
    expect(refundBatchSize(5001, 5000)).toBe(1);
  });

  it('keeps the worst case (every call times out) below the lease for the default config', () => {
    expect(refundBatchSize(30_000, 5000) * 5000).toBeLessThan(30_000);
  });
});
