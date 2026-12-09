import { describe, expect, it, vi } from 'vitest';
import { FakeClock } from '../../../shared/clock/index.js';
import { RefundJob } from '../application/refund.job.js';
import type { ClaimedRefund, PaymentProviderPort, RefundStore } from '../application/ports.js';

const NOW = new Date('2026-12-09T12:00:00Z');
const row = (id: string): ClaimedRefund => ({ orderId: id, sessionId: `cs_${id}`, attempts: 0 });

function setup(over: { provider?: Partial<PaymentProviderPort>; store?: Partial<RefundStore> } = {}) {
  const store: RefundStore = {
    claimDue: vi.fn(() => Promise.resolve([] as ClaimedRefund[])),
    markRefunded: vi.fn(() => Promise.resolve()),
    recordFailure: vi.fn(() => Promise.resolve()),
    ...over.store,
  };
  const provider: PaymentProviderPort = {
    createSession: vi.fn(),
    refund: vi.fn(() => Promise.resolve({ ok: true } as const)),
    ...over.provider,
  };
  const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const job = new RefundJob(store, provider, new FakeClock(NOW), 30_000, log);
  return { job, store, provider, log };
}

describe('RefundJob', () => {
  it('claims at most the batch that fits the lease', async () => {
    const { job, store } = setup();
    await job.claim(store);
    expect(store.claimDue).toHaveBeenCalledWith(NOW, new Date(NOW.getTime() + 30_000), 5);
  });

  it('forgets rows claimed by an earlier, never processed claim', async () => {
    const { job, store, provider } = setup({ store: { claimDue: vi.fn().mockResolvedValueOnce([row('a')]).mockResolvedValueOnce([row('b')]) } });
    await job.claim(store);
    await job.claim(store);
    await job.process();
    expect(provider.refund).toHaveBeenCalledTimes(1);
    expect(provider.refund).toHaveBeenCalledWith({ orderId: 'b', sessionId: 'cs_b' });
  });

  it('one failing order does not abort the batch, and the log line is a constant', async () => {
    const markRefunded = vi.fn().mockRejectedValueOnce(new Error('secret-token-xyz')).mockResolvedValue(undefined);
    const { job, store, provider, log } = setup({ store: { claimDue: vi.fn().mockResolvedValue([row('a'), row('b')]), markRefunded } });
    await job.claim(store);
    await expect(job.process()).resolves.toBeUndefined();
    expect(provider.refund).toHaveBeenCalledTimes(2);
    expect(markRefunded).toHaveBeenCalledTimes(2);
    expect(log.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.error.mock.calls)).not.toContain('secret-token-xyz');
    expect(log.error.mock.calls[0]?.[1]).toBe('refund processing failed, retried after the lease');
  });
});
