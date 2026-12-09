import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { send } from '../../../../tests/helpers/inventory-http.js';
import { purchasesEnv, type PurchasesEnv } from '../../../../tests/helpers/purchases-env.js';

let env: PurchasesEnv;
beforeAll(async () => { env = await purchasesEnv('claimrace'); }, 60_000);
afterAll(() => env.close());

describe('POST /api/gifts/claim/:token, parallel claims (D32)', () => {
  it('lets exactly one of 5 parallel POSTs win; the other four get 410 ALREADY_CLAIMED, claimed_at is set once', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 10, perPlayerLimit: 5 });
    const { orderId } = await env.confirmed(offerId, { quantity: 1, gift: true });
    await env.tickOutbox();
    const token = env.lastToken();
    const results = await Promise.all(Array.from({ length: 5 }, () => send(env.app, env.ben, 'POST', `/api/gifts/claim/${token}`)));
    expect(results.filter((r) => r.statusCode === 200)).toHaveLength(1);
    const gone = results.filter((r) => r.statusCode === 410);
    expect(gone).toHaveLength(4);
    for (const r of gone) expect(r.json()).toMatchObject({ error: { code: 'ALREADY_CLAIMED' } });
    const row = await env.prisma.giftClaim.findUniqueOrThrow({ where: { orderId } });
    expect(row.claimedAt).toEqual(env.clock.now());
  });
});
