import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { deliver } from '../../../../tests/helpers/payments.js';
import { paymentsEnv, type PaymentsEnv } from '../../../../tests/helpers/payments-env.js';

let env: PaymentsEnv;
beforeAll(async () => { env = await paymentsEnv('whunk'); }, 60_000);
afterAll(async () => {
  await env.prisma.webhookDelivery.deleteMany({ where: { providerEventId: { startsWith: env.fx.prefix } } });
  await env.close();
});

describe('webhook for an unknown order (F5 step 2)', () => {
  it('answers 404, records an unknown_order delivery, consumes no event id, and a re-delivery after the order exists is applied', async () => {
    const eventId = `${env.fx.prefix}-evt-1`;
    const unknownOrder = '3f1c0d52-6f0e-4d49-8f43-0d1f2f6c9a11';
    const first = await deliver(env.app, env.clock, { type: 'succeeded', sessionId: `${env.fx.prefix}-cs`, orderId: unknownOrder, eventId });
    expect(first.statusCode).toBe(404);
    expect(await env.prisma.webhookEvent.count({ where: { providerEventId: eventId } })).toBe(0);
    const rows = await env.prisma.webhookDelivery.findMany({ where: { providerEventId: eventId } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ outcome: 'unknown_order', orderId: null });

    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const { orderId, sessionId } = await env.place(offerId);
    const again = await deliver(env.app, env.clock, { type: 'succeeded', sessionId, orderId, eventId });
    expect(again.statusCode).toBe(200);
    expect(await env.prisma.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'confirmed' });
    expect((await env.prisma.webhookEvent.findUniqueOrThrow({ where: { providerEventId: eventId } })).outcome).toBe('applied');
  });

  it('finds the order by its provider session when metadata.order_id is not a known id', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const { orderId, sessionId } = await env.place(offerId);
    const res = await deliver(env.app, env.clock, { type: 'succeeded', sessionId, orderId: 'not-a-uuid' });
    expect(res.statusCode).toBe(200);
    expect(await env.prisma.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'confirmed' });
  });
});
