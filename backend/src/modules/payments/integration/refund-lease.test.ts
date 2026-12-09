import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { T_OPEN } from '../../../../tests/helpers/inventory.js';
import { lateRefundOrder, type Placed } from '../../../../tests/helpers/payments.js';
import { paymentsEnv, type PaymentsEnv } from '../../../../tests/helpers/payments-env.js';
import { MockPayAdapter } from '../infrastructure/mockpay.adapter.js';

let env: PaymentsEnv;
beforeAll(async () => { env = await paymentsEnv('reflease'); }, 60_000);
beforeEach(() => env.clock.set(T_OPEN));
afterAll(() => env.close());

const order = (p: Placed) => env.prisma.order.findUniqueOrThrow({ where: { id: p.orderId } });
const pending = async (): Promise<Placed> =>
  lateRefundOrder(env, await createOfferWithStock(env.prisma, env.fx, { totalUnits: 2 }));

describe('refund lease (D43)', () => {
  it('two job runs in parallel make one provider call, and a leased row is not picked', async () => {
    const p = await pending();
    env.provider.refundCalls.length = 0;
    env.provider.refundDelayMs = 200;
    const [first, second] = [env.refundWorker(), env.refundWorker()];
    const runs = Promise.all([first.tick('refund'), second.tick('refund')]);
    await new Promise((r) => setTimeout(r, 100));
    // While the provider call is in flight the row carries the lease: now + REFUND_LEASE_MS.
    expect((await order(p)).nextRefundAt).toEqual(new Date(env.clock.now().getTime() + 30_000));
    const third = env.refundWorker();
    await third.tick('refund');
    await runs;
    env.provider.refundDelayMs = 0;
    expect(env.provider.refundCalls).toHaveLength(1);
    expect(await order(p)).toMatchObject({ status: 'refunded' });
  });

  it('a lost response followed by a retry with the same key ends refunded, not refund_failed', async () => {
    const p = await pending();
    const stored = new Map<string, string>();
    const keys: string[] = [];
    let call = 0;
    const fetchFn: typeof fetch = (_url, init) => {
      const key = new Headers(init?.headers).get('idempotency-key') ?? '';
      keys.push(key);
      call += 1;
      const body = JSON.stringify({ id: 're_1', sessionId: p.sessionId, status: 'refunded', amount: 1000 });
      if (call === 1) {
        stored.set(key, body); // the provider refunded, the answer never arrived
        return Promise.reject(new TypeError('fetch failed'));
      }
      return Promise.resolve(new Response(stored.get(key) ?? '{}', { status: stored.has(key) ? 200 : 404 }));
    };
    const adapter = new MockPayAdapter({ baseUrl: 'http://mock-pay:8081', apiKey: 'k'.repeat(32), fetchFn });
    const worker = env.refundWorker({ provider: adapter });
    await worker.tick('refund');
    expect((await order(p)).status).toBe('refund_pending');
    env.clock.advance(5000);
    await worker.tick('refund');
    expect(await order(p)).toMatchObject({ status: 'refunded', refundAttempts: 1 });
    expect(keys).toEqual([`refund:${p.orderId}`, `refund:${p.orderId}`]);
  });
});

describe('refund lease, same Idempotency-Key retries (D43)', () => {
  it('a failed attempt then a retry with the same key calls the provider again and succeeds', async () => {
    const p = await pending();
    const answers = [503, 201];
    const keys: string[] = [];
    const fetchFn: typeof fetch = (_url, init) => {
      keys.push(new Headers(init?.headers).get('idempotency-key') ?? '');
      const status = answers.shift() ?? 500;
      const body = status === 201 ? { id: 're_2', sessionId: p.sessionId, status: 'refunded', amount: 1000 } : { error: { code: 'PROVIDER_UNAVAILABLE' } };
      return Promise.resolve(new Response(JSON.stringify(body), { status }));
    };
    const worker = env.refundWorker({ provider: new MockPayAdapter({ baseUrl: 'http://mock-pay:8081', apiKey: 'k'.repeat(32), fetchFn }) });
    await worker.tick('refund');
    env.clock.advance(5000);
    await worker.tick('refund');
    expect(await order(p)).toMatchObject({ status: 'refunded' });
    expect(keys).toEqual([`refund:${p.orderId}`, `refund:${p.orderId}`]);
  });
});

describe('admin refund and Retry refund (F8)', () => {
  it('a confirmed order and a refund_failed order become refund_pending due at once, with an audit row', async () => {
    const admin = env.fx.beneficiaryId;
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const confirmed = await env.place(offerId, { gift: true });
    await env.app.payments?.webhook.process({
      providerEventId: `evt_${confirmed.sessionId}_succeeded`, type: 'succeeded', sessionId: confirmed.sessionId, orderId: confirmed.orderId, payload: {}, amountMinor: 1000, currency: 'USD',
    });
    await env.app.payments?.refunds.refund(confirmed.orderId, admin);
    expect(await order(confirmed)).toMatchObject({ status: 'refund_pending', refundReason: 'admin', nextRefundAt: env.clock.now(), refundAttempts: 0 });
    expect(await env.prisma.giftClaim.findUniqueOrThrow({ where: { orderId: confirmed.orderId } }))
      .toMatchObject({ revokedAt: env.clock.now(), emailStatus: 'dead' });
    expect(await env.prisma.auditLog.count({ where: { targetId: confirmed.orderId, action: 'order.refund', actorId: admin } })).toBe(1);

    const failed = await pending();
    await env.prisma.order.update({ where: { id: failed.orderId }, data: { status: 'refund_failed', nextRefundAt: null, refundAttempts: 6 } });
    await env.app.payments?.refunds.retry(failed.orderId, admin);
    expect(await order(failed)).toMatchObject({ status: 'refund_pending', refundReason: 'late_sold_out', nextRefundAt: env.clock.now(), refundAttempts: 0 });
    await env.prisma.auditLog.deleteMany({ where: { targetId: { in: [confirmed.orderId, failed.orderId] } } });
  });

  it('answers 409 NOT_REFUNDABLE for any other state, and 404 for an unknown order', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const p = await env.place(offerId);
    await expect(env.app.payments?.refunds.refund(p.orderId, env.fx.buyerId)).rejects.toMatchObject({ code: 'NOT_REFUNDABLE', statusCode: 409 });
    await expect(env.app.payments?.refunds.retry(p.orderId, env.fx.buyerId)).rejects.toMatchObject({ code: 'NOT_REFUNDABLE' });
    await expect(env.app.payments?.refunds.refund('3f1c0d52-6f0e-4d49-8f43-0d1f2f6c9a11', env.fx.buyerId)).rejects.toMatchObject({ statusCode: 404 });
  });
});
