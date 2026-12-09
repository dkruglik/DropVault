import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { T_OPEN } from '../../../../tests/helpers/inventory.js';
import { failedRefund, lateRefundOrder, paymentsDeps, spyLog, type Placed } from '../../../../tests/helpers/payments.js';
import { paymentsEnv, type PaymentsEnv } from '../../../../tests/helpers/payments-env.js';
import { buildTestApp } from '../../../../tests/helpers/test-app.js';

let env: PaymentsEnv;
beforeAll(async () => { env = await paymentsEnv('refretry'); }, 60_000);
beforeEach(() => env.clock.set(T_OPEN));
afterAll(() => env.close());

const SECOND = 1000;
const order = (p: Placed) => env.prisma.order.findUniqueOrThrow({ where: { id: p.orderId } });
const pending = async (): Promise<Placed> =>
  lateRefundOrder(env, await createOfferWithStock(env.prisma, env.fx, { totalUnits: 2 }));

describe('refund retry (F6, rule 23)', () => {
  it('fails once, then refunds within 60 s of FakeClock time', async () => {
    const p = await pending();
    const worker = env.refundWorker();
    const started = env.clock.now();
    env.provider.refundScript = [failedRefund()];
    expect(await worker.tick('refund')).toBe('ran');
    expect(await order(p)).toMatchObject({ status: 'refund_pending', refundAttempts: 1, nextRefundAt: new Date(env.clock.now().getTime() + 5 * SECOND) });
    env.clock.advance(5 * SECOND);
    await worker.tick('refund');
    expect(await order(p)).toMatchObject({
      status: 'refunded', paymentStatus: 'refunded', nextRefundAt: null, refundReason: 'late_sold_out', refundedAt: env.clock.now(),
    });
    expect(env.clock.now().getTime() - started.getTime()).toBeLessThanOrEqual(60 * SECOND);
    expect(env.provider.refundCalls).toEqual([{ orderId: p.orderId, sessionId: p.sessionId }, { orderId: p.orderId, sessionId: p.sessionId }]);
  });

  it('backs off 5, 10, 20, 40, 60 s and ends in refund_failed after the 6th failure, never picked again', async () => {
    const p = await pending();
    const spy = spyLog();
    const worker = env.refundWorker({ log: spy.log });
    env.provider.refundScript = Array.from({ length: 6 }, () => failedRefund('PROVIDER_UNAVAILABLE'));
    const delays: number[] = [];
    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await worker.tick('refund');
      const row = await order(p);
      expect(row).toMatchObject({ status: 'refund_pending', refundAttempts: attempt });
      const delay = (row.nextRefundAt?.getTime() ?? 0) - env.clock.now().getTime();
      delays.push(delay / SECOND);
      env.clock.advance(delay - 1);
      await worker.tick('refund');
      expect((await order(p)).refundAttempts).toBe(attempt);
      env.clock.advance(1);
    }
    expect(delays).toEqual([5, 10, 20, 40, 60]);
    await worker.tick('refund');
    expect(await order(p)).toMatchObject({ status: 'refund_failed', paymentStatus: 'succeeded', refundAttempts: 6, nextRefundAt: null });
    const calls = env.provider.refundCalls.length;
    env.clock.advance(3_600_000);
    await worker.tick('refund');
    expect(env.provider.refundCalls).toHaveLength(calls);
    expect(spy.lines.filter((l) => l.level === 'warn')).toHaveLength(5);
    const error = spy.lines.find((l) => l.level === 'error');
    expect(error?.obj).toMatchObject({ orderId: p.orderId, attempts: 6, providerStatus: '503', providerCode: 'PROVIDER_UNAVAILABLE' });
  });
});

describe('refund job batches (D43)', () => {
  it('keeps one provider call per due order and refunds each order exactly once', async () => {
    const a = await pending();
    const b = await pending();
    const worker = env.refundWorker();
    env.provider.refundCalls.length = 0;
    await worker.tick('refund');
    expect(env.provider.refundCalls.map((c) => c.orderId).sort()).toEqual([a.orderId, b.orderId].sort());
    expect((await order(a)).status).toBe('refunded');
    expect((await order(b)).status).toBe('refunded');
  });
});

describe('kick() after commit (D43)', () => {
  let kickApp: FastifyInstance;
  afterAll(async () => { await kickApp.close(); });

  it('refunds within milliseconds of the webhook commit without waiting for an interval tick', async () => {
    kickApp = buildTestApp(env.prisma, { clock: env.clock, jobs: true, payments: paymentsDeps(env.provider) });
    await kickApp.ready();
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 2 });
    env.provider.refundCalls.length = 0;
    const p = await lateRefundOrder({ ...env, app: kickApp }, offerId);
    await vi.waitFor(async () => { expect((await order(p)).status).toBe('refunded'); }, { timeout: 3000, interval: 25 });
    expect(env.provider.refundCalls).toHaveLength(1);
  });
});
