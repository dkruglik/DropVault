import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { get, send } from '../../../../tests/helpers/inventory-http.js';
import { deliver } from '../../../../tests/helpers/payments.js';
import { purchasesEnv, type PurchasesEnv } from '../../../../tests/helpers/purchases-env.js';

let env: PurchasesEnv;
beforeAll(async () => { env = await purchasesEnv('pause'); }, 60_000);
afterAll(() => env.close());

const reserve = (offerId: string) => send(env.app, env.stranger, 'POST', '/api/reservations', { offerId, quantity: 1 });

describe('REQ-32 pause and resume (D21)', () => {
  it('a paused drop rejects new reservations with 422 PAUSED, an existing hold can still be paid, resume reopens', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 10, perPlayerLimit: 5 });
    const hold = await env.app.inventory.reserve.reserve({ buyerId: env.fx.buyerId, offerId, quantity: 1 });
    const { orderId } = await (env.app.payments?.checkout.checkout(hold.reservationId, env.fx.buyerId) ?? Promise.reject(new Error('no payments')));
    const paused = await send(env.app, env.admin, 'POST', `/api/admin/drops/${offerId}/pause`);
    expect(paused.statusCode).toBe(200);
    expect(paused.json()).toMatchObject({ id: offerId, paused: true });
    expect((await env.prisma.offer.findUniqueOrThrow({ where: { id: offerId } })).pausedAt).not.toBeNull();

    const blocked = await reserve(offerId);
    expect(blocked.statusCode).toBe(422);
    expect(blocked.json()).toMatchObject({ error: { code: 'PAUSED' } });

    const order = await env.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    const res = await deliver(env.app, env.clock, { type: 'succeeded', sessionId: order.providerSessionId ?? '', orderId, body: { amount: Number(order.amountMinor) } });
    expect(res.statusCode).toBe(200);
    expect(await env.prisma.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'confirmed' });

    const resumed = await send(env.app, env.admin, 'POST', `/api/admin/drops/${offerId}/resume`);
    expect(resumed.json()).toMatchObject({ id: offerId, paused: false, pausedAt: null });
    expect((await reserve(offerId)).statusCode).toBe(201);
  });

  it('writes audit rows, is idempotent and clears the catalog cache so the paused badge shows at once', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 3 });
    const badge = async (): Promise<boolean> => ((await env.app.inject({ url: `/api/offers/${offerId}` })).json() as { offer: { paused: boolean } }).offer.paused;
    expect(await badge()).toBe(false);
    expect((await send(env.app, env.admin, 'POST', `/api/admin/drops/${offerId}/pause`)).statusCode).toBe(200);
    expect((await send(env.app, env.admin, 'POST', `/api/admin/drops/${offerId}/pause`)).statusCode).toBe(200);
    expect(await badge()).toBe(true);
    await send(env.app, env.admin, 'POST', `/api/admin/drops/${offerId}/resume`);
    expect(await env.prisma.auditLog.findMany({ where: { targetId: offerId }, orderBy: { id: 'asc' }, select: { action: true } }))
      .toEqual([{ action: 'drop.pause' }, { action: 'drop.resume' }]);
    expect((await get(env.app, `/api/admin/drops/${offerId}/stock`, env.admin)).statusCode).toBe(200);
  });

  it('parallel pause and resume leave paused_at and the audit rows consistent: rows only for real changes', async () => {
    for (let i = 0; i < 5; i += 1) {
      const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 3 });
      const [a, b] = await Promise.all([
        send(env.app, env.admin, 'POST', `/api/admin/drops/${offerId}/pause`),
        send(env.app, env.admin, 'POST', `/api/admin/drops/${offerId}/resume`),
      ]);
      expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
      const actions = (await env.prisma.auditLog.findMany({ where: { targetId: offerId }, orderBy: { id: 'asc' }, select: { action: true } })).map((r) => r.action);
      const { pausedAt } = await env.prisma.offer.findUniqueOrThrow({ where: { id: offerId } });
      expect(actions).toEqual(pausedAt === null ? ['drop.pause', 'drop.resume'] : ['drop.pause']);
    }
  });

  it('answers 404 for an unknown drop', async () => {
    expect((await send(env.app, env.admin, 'POST', '/api/admin/drops/00000000-0000-4000-8000-000000000000/pause')).statusCode).toBe(404);
    expect((await send(env.app, env.admin, 'POST', '/api/admin/drops/00000000-0000-4000-8000-000000000000/resume')).statusCode).toBe(404);
  });
});
