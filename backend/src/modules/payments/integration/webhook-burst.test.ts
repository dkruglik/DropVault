import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { deliver } from '../../../../tests/helpers/payments.js';
import { paymentsEnv, type PaymentsEnv } from '../../../../tests/helpers/payments-env.js';

let env: PaymentsEnv;
beforeAll(async () => { env = await paymentsEnv('whburst'); }, 60_000);
afterAll(() => env.close());

describe('webhook burst (D30: the HMAC is the only protection, no IP rate limit)', () => {
  it('accepts 600 valid signed deliveries in quick succession, none answered 429', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const { orderId, sessionId } = await env.place(offerId);
    const codes: number[] = [];
    for (let batch = 0; batch < 12; batch += 1) {
      const sent = await Promise.all(Array.from({ length: 50 }, () => deliver(env.app, env.clock, { type: 'succeeded', sessionId, orderId })));
      codes.push(...sent.map((r) => r.statusCode));
    }
    expect(codes).toHaveLength(600);
    expect(codes.every((c) => c === 200)).toBe(true);
    expect(await env.prisma.webhookDelivery.count({ where: { orderId } })).toBe(600);
  }, 120_000);
});
