import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { readStock } from '../../../../tests/helpers/inventory.js';
import { deliver } from '../../../../tests/helpers/payments.js';
import { paymentsEnv, type PaymentsEnv } from '../../../../tests/helpers/payments-env.js';

let env: PaymentsEnv;
beforeAll(async () => { env = await paymentsEnv('whidem'); }, 60_000);
afterAll(() => env.close());

describe('webhook idempotency (REQ-19, D5, D42)', () => {
  it('3x succeeded then failed: 2 event rows, 4 delivery rows, one confirmation, stock counted once', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const { orderId, sessionId } = await env.place(offerId);
    const codes: number[] = [];
    for (const type of ['succeeded', 'succeeded', 'succeeded', 'failed'] as const) {
      codes.push((await deliver(env.app, env.clock, { type, sessionId, orderId })).statusCode);
    }
    expect(codes).toEqual([200, 200, 200, 200]);
    const events = await env.prisma.webhookEvent.findMany({ where: { orderId }, orderBy: { id: 'asc' } });
    expect(events.map((e) => [e.providerEventId, e.outcome])).toEqual([
      [`evt_${sessionId}_succeeded`, 'applied'], [`evt_${sessionId}_failed`, 'ignored_terminal'],
    ]);
    const deliveries = await env.prisma.webhookDelivery.findMany({ where: { orderId }, orderBy: { id: 'asc' } });
    expect(deliveries.map((d) => d.outcome)).toEqual(['applied', 'duplicate', 'duplicate', 'ignored_terminal']);
    expect(await env.prisma.order.findUniqueOrThrow({ where: { id: orderId } }))
      .toMatchObject({ status: 'confirmed', paymentStatus: 'succeeded' });
    expect(await readStock(env.prisma, offerId)).toMatchObject({ available: 3, reserved: 0, sold: 2 });
    expect(await env.prisma.receipt.count({ where: { orderId } })).toBe(1);
  });

  it('parallel duplicates of one event confirm once', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const { orderId, sessionId } = await env.place(offerId);
    const results = await Promise.all(Array.from({ length: 5 }, () => deliver(env.app, env.clock, { type: 'succeeded', sessionId, orderId })));
    expect(results.map((r) => r.statusCode)).toEqual([200, 200, 200, 200, 200]);
    const outcomes = (await env.prisma.webhookDelivery.findMany({ where: { orderId } })).map((d) => d.outcome).sort();
    expect(outcomes).toEqual(['applied', 'duplicate', 'duplicate', 'duplicate', 'duplicate']);
    expect(await readStock(env.prisma, offerId)).toMatchObject({ reserved: 0, sold: 2 });
  });
});
