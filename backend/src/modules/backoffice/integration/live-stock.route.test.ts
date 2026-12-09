import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AdminDropsResponseSchema, StockResponseSchema } from '@dropvault/shared';
import { createNumberedOffer, createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { get } from '../../../../tests/helpers/inventory-http.js';
import { purchasesEnv, type PurchasesEnv } from '../../../../tests/helpers/purchases-env.js';

let env: PurchasesEnv;
beforeAll(async () => { env = await purchasesEnv('livestock'); }, 60_000);
afterAll(() => env.close());

describe('REQ-29 live stock', () => {
  it('GET /api/admin/drops/:id/stock is no-store and follows reservations and sales at once', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 10, perPlayerLimit: 5 });
    const read = async () => get(env.app, `/api/admin/drops/${offerId}/stock`, env.admin);
    const first = await read();
    expect(first.statusCode).toBe(200);
    expect(first.headers['cache-control']).toBe('no-store');
    expect(StockResponseSchema.parse(first.json())).toMatchObject({ offerId, total: 10, available: 10, reserved: 0, sold: 0 });
    await env.confirmed(offerId, { quantity: 2 });
    await env.app.inventory.reserve.reserve({ buyerId: env.fx.beneficiaryId, offerId, quantity: 3 });
    expect(StockResponseSchema.parse((await read()).json())).toMatchObject({ available: 5, reserved: 3, sold: 2 });
  });

  it('answers 404 for an unknown drop and 400 for a malformed id', async () => {
    expect((await get(env.app, '/api/admin/drops/00000000-0000-4000-8000-000000000000/stock', env.admin)).statusCode).toBe(404);
    expect((await get(env.app, '/api/admin/drops/nope/stock', env.admin)).statusCode).toBe(400);
  });

  it('GET /api/admin/drops lists drops with counters, derived state and the paused flag, no-store, paginated', async () => {
    const pooled = await createOfferWithStock(env.prisma, env.fx, { title: `${env.fx.prefix} a`, totalUnits: 4 }, { sold: 4 });
    const numbered = await createNumberedOffer(env.prisma, env.fx, 3, { title: `${env.fx.prefix} b`, pausedAt: new Date() });
    const res = await get(env.app, '/api/admin/drops?pageSize=100', env.admin);
    expect(res.headers['cache-control']).toBe('no-store');
    const page = AdminDropsResponseSchema.parse(res.json());
    const byId = new Map(page.drops.map((d) => [d.id, d]));
    expect(byId.get(pooled)).toMatchObject({ state: 'sold_out', sold: 4, available: 0, paused: false, gameName: env.fx.prefix });
    expect(byId.get(numbered)).toMatchObject({ state: 'live', paused: true, stockType: 'numbered', available: 3 });
    const small = AdminDropsResponseSchema.parse((await get(env.app, '/api/admin/drops?pageSize=1&page=2', env.admin)).json());
    expect(small.drops).toHaveLength(1);
    expect(small.total).toBe(page.total);
  });
});
