import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MyPurchasesResponseSchema } from '@dropvault/shared';
import { createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { get, send } from '../../../../tests/helpers/inventory-http.js';
import { deliver } from '../../../../tests/helpers/payments.js';
import { purchasesEnv, type PurchasesEnv } from '../../../../tests/helpers/purchases-env.js';

let env: PurchasesEnv;
beforeAll(async () => { env = await purchasesEnv('giftlimit'); }, 60_000);
afterAll(() => env.close());

/** The recipient owns `quantity` confirmed units of the offer (a real hold, checkout and signed webhook). */
async function recipientOwns(offerId: string, quantity: number): Promise<void> {
  const hold = await env.app.inventory.reserve.reserve({ buyerId: env.fx.beneficiaryId, offerId, quantity });
  const { orderId } = await (env.app.payments?.checkout.checkout(hold.reservationId, env.fx.beneficiaryId) ?? Promise.reject(new Error('no payments')));
  const order = await env.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
  await deliver(env.app, env.clock, {
    type: 'succeeded', sessionId: order.providerSessionId ?? '', orderId, body: { amount: Number(order.amountMinor) },
  });
}

describe('REQ-25 a gift counts toward the recipient\'s limit, not the buyer\'s', () => {
  it('answers 409 LIMIT_EXCEEDED when the recipient already owns the limit', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 10, perPlayerLimit: 1 });
    await recipientOwns(offerId, 1);
    const res = await send(env.app, env.buyer, 'POST', '/api/reservations', { offerId, quantity: 1, recipientHandle: `${env.fx.prefix}-ben` });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { code: 'LIMIT_EXCEEDED' } });
  });

  it('succeeds when the recipient owns none: listed for the recipient, one email with a claim link, buyer\'s own quota untouched', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 10, perPlayerLimit: 1 });
    const sentBefore = env.email.sent.length;
    const res = await send(env.app, env.buyer, 'POST', '/api/reservations', { offerId, quantity: 1, recipientHandle: `${env.fx.prefix}-ben` });
    expect(res.statusCode).toBe(201);
    const { reservationId } = res.json() as { reservationId: string };
    const checkout = await send(env.app, env.buyer, 'POST', `/api/reservations/${reservationId}/checkout`);
    const { orderId } = checkout.json() as { orderId: string };
    const order = await env.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    await deliver(env.app, env.clock, {
      type: 'succeeded', sessionId: order.providerSessionId ?? '', orderId, body: { amount: Number(order.amountMinor) },
    });

    const theirs = MyPurchasesResponseSchema.parse((await get(env.app, '/api/me/purchases', env.ben)).json());
    expect(theirs.purchases.find((p) => p.orderId === orderId)).toMatchObject({ direction: 'received', giftClaim: 'unclaimed' });

    expect(await env.tickOutbox()).toBe('ran');
    expect(env.email.sent).toHaveLength(sentBefore + 1);
    const mail = env.email.sent.at(-1);
    expect(mail?.to).toBe(`${env.fx.prefix}-ben@test.local`);
    const token = env.lastToken();
    expect(mail?.text).toContain(`http://localhost:5173/claim/${token}`);
    const claim = await env.prisma.giftClaim.findUniqueOrThrow({ where: { orderId } });
    expect(claim).toMatchObject({ emailStatus: 'sent', tokenHash: createHash('sha256').update(token).digest('hex') });

    const own = await send(env.app, env.buyer, 'POST', '/api/reservations', { offerId, quantity: 1 });
    expect(own.statusCode).toBe(201);
  });
});
