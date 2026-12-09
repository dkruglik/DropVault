import { describe, expect, it } from 'vitest';
import { displayStatusOf } from '../domain/display-status.js';
import { lateRefusal } from '../domain/late-refusal.js';

const NOW = new Date('2026-12-09T12:00:00Z');
const base = { now: NOW, endsAt: new Date(NOW.getTime() + 1000), used: 0, quantity: 2, limit: 2 };

describe('lateRefusal (F6 step 2)', () => {
  it('lets a payment through while the drop runs and the limit holds', () => {
    expect(lateRefusal(base)).toBeNull();
  });

  it('refuses after the drop ended, ended before limit', () => {
    expect(lateRefusal({ ...base, endsAt: NOW, used: 5 })).toBe('late_ended');
  });

  it('refuses when used + quantity exceeds the limit', () => {
    expect(lateRefusal({ ...base, used: 1 })).toBe('late_limit');
  });
});

describe('displayStatusOf (D39)', () => {
  it('derives the pending order from the hold', () => {
    expect(displayStatusOf('pending_payment', 'active_fresh')).toBe('pending');
    expect(displayStatusOf('pending_payment', 'active_expired')).toBe('expired');
    expect(displayStatusOf('pending_payment', 'expired')).toBe('expired');
    expect(displayStatusOf('pending_payment', 'released')).toBe('cancelled');
  });

  it('shows every other status as it is', () => {
    expect(displayStatusOf('refund_failed', 'expired')).toBe('refund_failed');
    expect(displayStatusOf('confirmed', 'released')).toBe('confirmed');
  });
});
