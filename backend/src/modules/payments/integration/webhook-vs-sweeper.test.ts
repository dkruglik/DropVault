import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createNumberedOffer, createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { readStock, T_OPEN } from '../../../../tests/helpers/inventory.js';
import { deliver } from '../../../../tests/helpers/payments.js';
import { paymentsEnv, type PaymentsEnv } from '../../../../tests/helpers/payments-env.js';
import { PrismaInventoryTx } from '../../inventory/infrastructure/prisma-inventory-tx.js';

let env: PaymentsEnv;
beforeAll(async () => { env = await paymentsEnv('whswp'); }, 60_000);
afterAll(() => env.close());

const RUNS = 50;

async function sweep(): Promise<void> {
  await env.prisma.$transaction((tx) => env.app.inventory.expiry.sweepBatch(new PrismaInventoryTx(tx)));
}

describe('webhook racing the sweeper and cancel on one reservation (D44)', () => {
  it('keeps the counters consistent and ends the order confirmed or through F6, every run', async () => {
    for (let i = 0; i < RUNS; i += 1) {
      env.clock.set(T_OPEN);
      const offerId = i % 2 === 0
        ? await createOfferWithStock(env.prisma, env.fx, { totalUnits: 4 })
        : await createNumberedOffer(env.prisma, env.fx, 4);
      const p = await env.place(offerId, i % 2 === 0 ? {} : { serials: [1, 4] });
      // Right on the expiry boundary: the hold is expired for the sweeper, the webhook sees what it finds.
      env.clock.set(new Date(T_OPEN.getTime() + 7 * 60_000));
      const racer = i % 3 === 0
        ? env.app.inventory.cancel.cancel(p.reservationId, env.fx.buyerId).catch(() => undefined)
        : sweep();
      const [res] = await Promise.all([deliver(env.app, env.clock, { type: 'succeeded', sessionId: p.sessionId, orderId: p.orderId }), racer]);
      expect(res.statusCode).toBe(200);
      const order = await env.prisma.order.findUniqueOrThrow({ where: { id: p.orderId } });
      expect(['confirmed', 'refund_pending']).toContain(order.status);
      const stock = await readStock(env.prisma, offerId);
      expect(stock.sold).toBe(order.status === 'confirmed' ? 2 : 0);
      expect(stock.reserved).toBe(0);
    }
  }, 30_000); // 50 database races: about 5.5 s on a loaded Windows host, over the 5 s default.

  it('a failed webhook racing the sweeper never double-releases', async () => {
    env.clock.set(T_OPEN);
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 4 });
    const p = await env.place(offerId);
    env.clock.set(new Date(T_OPEN.getTime() + 7 * 60_000));
    await Promise.all([sweep(), deliver(env.app, env.clock, { type: 'failed', sessionId: p.sessionId, orderId: p.orderId })]);
    expect(await readStock(env.prisma, offerId)).toEqual({ total: 4, available: 4, reserved: 0, sold: 0 });
    expect((await env.prisma.order.findUniqueOrThrow({ where: { id: p.orderId } })).status).toBe('failed');
  });
});
