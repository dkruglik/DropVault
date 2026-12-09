import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { deliver } from '../../../../tests/helpers/payments.js';
import { paymentsEnv, type PaymentsEnv } from '../../../../tests/helpers/payments-env.js';

let env: PaymentsEnv;
beforeAll(async () => { env = await paymentsEnv('whpay'); }, 60_000);
afterAll(() => env.close());

const orderOf = (id: string) => env.prisma.order.findUniqueOrThrow({ where: { id } });

describe('webhook amount and currency (decision: 422 amount_mismatch, order untouched)', () => {
  it.each([
    ['a smaller amount', { amount: 999 }],
    ['a larger amount', { amount: 1001 }],
    ['another currency', { currency: 'EUR' }],
  ])('rejects %s with 422, records the delivery and changes nothing', async (_name, body) => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const { orderId, sessionId } = await env.place(offerId);
    const res = await deliver(env.app, env.clock, { type: 'succeeded', sessionId, orderId, body });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ error: { code: 'WEBHOOK_AMOUNT_MISMATCH' } });
    expect(await orderOf(orderId)).toMatchObject({ status: 'pending_payment', paymentStatus: 'pending', paidAt: null });
    expect((await env.prisma.webhookDelivery.findMany({ where: { orderId } })).map((d) => d.outcome)).toEqual(['amount_mismatch']);
    expect(await env.prisma.webhookEvent.count({ where: { orderId } })).toBe(0);
    // The event id is not consumed: the correct event is applied afterwards.
    expect((await deliver(env.app, env.clock, { type: 'succeeded', sessionId, orderId })).statusCode).toBe(200);
    expect(await orderOf(orderId)).toMatchObject({ status: 'confirmed' });
  });
});

describe('webhook payload handling', () => {
  it('stores the raw event JSON in webhook_events.payload, not the validated subset', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const { orderId, sessionId } = await env.place(offerId);
    await deliver(env.app, env.clock, { type: 'succeeded', sessionId, orderId, body: { extra: { providerNote: 'kept' } } });
    const row = await env.prisma.webhookEvent.findFirstOrThrow({ where: { orderId } });
    expect(row.payload).toMatchObject({ providerNote: 'kept', created: 1, data: { amount: 1000 } });
  });

  it('finds the order by provider session when the event has no metadata.order_id (F5)', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const { orderId, sessionId } = await env.place(offerId);
    const res = await deliver(env.app, env.clock, { type: 'succeeded', sessionId, orderId, body: { omitOrderId: true } });
    expect(res.statusCode).toBe(200);
    expect(await orderOf(orderId)).toMatchObject({ status: 'confirmed' });
  });
});
