import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { readStock } from '../../../../tests/helpers/inventory.js';
import { eventBody, sign, TEST_WEBHOOK_SECRET } from '../../../../tests/helpers/payments.js';
import { paymentsEnv, type PaymentsEnv } from '../../../../tests/helpers/payments-env.js';

let env: PaymentsEnv;
beforeAll(async () => { env = await paymentsEnv('whsig'); }, 60_000);
afterAll(() => env.close());

async function counts(): Promise<{ events: number; deliveries: number }> {
  return {
    events: await env.prisma.webhookEvent.count({ where: { order: { offer: { gameId: env.fx.gameId } } } }),
    deliveries: await env.prisma.webhookDelivery.count({ where: { order: { offer: { gameId: env.fx.gameId } } } }),
  };
}

describe('webhook signature gate (principle 2, no rows change)', () => {
  it('rejects a missing, tampered, wrong-secret and stale signature with 401 and writes nothing', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const { orderId, sessionId } = await env.place(offerId);
    const body = eventBody('succeeded', sessionId, orderId);
    const t = Math.floor(env.clock.now().getTime() / 1000);
    const post = (payload: string, signature: string | undefined) =>
      env.app.inject({
        method: 'POST', url: '/internal/webhooks/mockpay', payload,
        headers: { 'content-type': 'application/json', ...(signature === undefined ? {} : { 'x-mockpay-signature': signature }) },
      });
    const before = await counts();
    const attempts = [
      post(body, undefined),
      post(body.replace('succeeded', 'failed'), sign(body, t)),
      post(body, sign(body, t, 'w'.repeat(40))),
      post(body, sign(body, t - 301)),
    ];
    for (const res of await Promise.all(attempts)) {
      expect(res.statusCode).toBe(401);
      expect(res.json()).toEqual({ error: { code: 'WEBHOOK_SIGNATURE_INVALID', message: 'Invalid webhook signature' } });
    }
    expect(await counts()).toEqual(before);
    expect(await env.prisma.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'pending_payment' });
    expect(await readStock(env.prisma, offerId)).toMatchObject({ reserved: 2, sold: 0 });
  });
});

describe('webhook signature gate, accepted input', () => {
  it('accepts a valid signature over the exact bytes sent, and rejects a body that is not an event', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const { orderId, sessionId } = await env.place(offerId);
    const t = Math.floor(env.clock.now().getTime() / 1000);
    const spaced = ` ${eventBody('succeeded', sessionId, orderId)} `;
    const ok = await env.app.inject({
      method: 'POST', url: '/internal/webhooks/mockpay', payload: spaced,
      headers: { 'content-type': 'application/json', 'x-mockpay-signature': sign(spaced, t) },
    });
    expect(ok.statusCode).toBe(200);
    const junk = '{"hello":1}';
    const bad = await env.app.inject({
      method: 'POST', url: '/internal/webhooks/mockpay', payload: junk,
      headers: { 'content-type': 'application/json', 'x-mockpay-signature': sign(junk, t) },
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
  });

  it('does not accept a browser session cookie on the internal route, and the secret is not a session credential', async () => {
    const res = await env.app.inject({
      method: 'POST', url: '/internal/webhooks/mockpay', payload: '{}',
      headers: { 'content-type': 'application/json', cookie: 'dv_session=abc' },
    });
    expect(res.statusCode).toBe(401);
    expect(TEST_WEBHOOK_SECRET.length).toBeGreaterThanOrEqual(32);
  });
});
