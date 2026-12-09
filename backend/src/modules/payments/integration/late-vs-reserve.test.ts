import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createNumberedOffer, createPlayers } from '../../../../tests/helpers/fixtures.js';
import { readStock, settle, T_OPEN } from '../../../../tests/helpers/inventory.js';
import { deliver } from '../../../../tests/helpers/payments.js';
import { paymentsEnv, type PaymentsEnv } from '../../../../tests/helpers/payments-env.js';
import { PrismaInventoryTx } from '../../inventory/infrastructure/prisma-inventory-tx.js';

let env: PaymentsEnv;
let others: string[];
beforeAll(async () => {
  env = await paymentsEnv('latevres');
  others = [env.fx.beneficiaryId, ...(await createPlayers(env.prisma, env.fx, 3))];
}, 60_000);
afterAll(() => env.close());

const RUNS = 50;
const reserveAs = (playerId: string, offerId: string, serials: number[]) =>
  env.app.inventory.reserve.reserve({ buyerId: playerId, offerId, quantity: serials.length, serials });

/**
 * After every run: the counters add up (and match the unit rows), `sold` equals the quantity of the
 * offer's confirmed orders, and an order that received a delivery is no longer pending.
 */
async function expectConsistent(offerId: string, delivered: boolean): Promise<void> {
  const stock = await readStock(env.prisma, offerId);
  const orders = await env.prisma.order.findMany({ where: { offerId } });
  const confirmedQty = orders.filter((o) => o.status === 'confirmed').reduce((n, o) => n + o.quantity, 0);
  expect(stock.sold).toBe(confirmedQty);
  if (delivered) expect(orders.every((o) => o.status !== 'pending_payment')).toBe(true);
}

/** No 40P01 (deadlock) or CHECK violation: every non-AppError would be counted as UNEXPECTED. */
function expectNoUnexpected(errors: Record<string, number>): void {
  expect(errors['UNEXPECTED'] ?? 0).toBe(0);
}

describe('payments transactions vs parallel reservations keep the D44 lock order', () => {
  it(`F5 confirm, F5 failed release and F2 cancel of {3,7} vs F1 asking for {3,7}: no deadlock in ${RUNS} runs`, async () => {
    for (let i = 0; i < RUNS; i += 1) {
      env.clock.set(T_OPEN);
      const offerId = await createNumberedOffer(env.prisma, env.fx, 10);
      const p = await env.place(offerId, { serials: [3, 7] });
      const action = [
        () => deliver(env.app, env.clock, { type: 'succeeded', sessionId: p.sessionId, orderId: p.orderId }),
        () => deliver(env.app, env.clock, { type: 'failed', sessionId: p.sessionId, orderId: p.orderId }),
        () => env.app.inventory.cancel.cancel(p.reservationId, env.fx.buyerId),
      ][i % 3];
      const out = await settle([action?.() ?? Promise.resolve(), ...others.map((id) => reserveAs(id, offerId, [3, 7]))]);
      expectNoUnexpected(out.errors);
      await expectConsistent(offerId, i % 3 !== 2);
    }
  }, 120_000);

  it(`F6 re-reserving "any" while F1 takes overlapping serials: no deadlock in ${RUNS} runs`, async () => {
    for (let i = 0; i < RUNS; i += 1) {
      env.clock.set(T_OPEN);
      const offerId = await createNumberedOffer(env.prisma, env.fx, 6);
      const p = await env.place(offerId, { quantity: 2 });
      env.clock.advance(8 * 60_000);
      const out = await settle([
        deliver(env.app, env.clock, { type: 'succeeded', sessionId: p.sessionId, orderId: p.orderId }),
        reserveAs(others[0] ?? '', offerId, [1, 2]), reserveAs(others[1] ?? '', offerId, [2, 3]), reserveAs(others[2] ?? '', offerId, [3, 6]),
      ]);
      expectNoUnexpected(out.errors);
      const order = await env.prisma.order.findUniqueOrThrow({ where: { id: p.orderId } });
      expect(['confirmed', 'refund_pending']).toContain(order.status);
      await expectConsistent(offerId, true);
    }
  }, 120_000);

  it(`the sweeper expiring holds with interleaved serials while F1 takes {lowest, highest}: no deadlock in ${RUNS} runs`, async () => {
    for (let i = 0; i < RUNS; i += 1) {
      env.clock.set(T_OPEN);
      const offerId = await createNumberedOffer(env.prisma, env.fx, 10);
      const holds = [[1, 6], [2, 7], [3, 8]];
      for (const [n, serials] of holds.entries()) await reserveAs(others[n] ?? '', offerId, serials);
      env.clock.advance(8 * 60_000);
      const sweep = env.prisma.$transaction((tx) => env.app.inventory.expiry.sweepBatch(new PrismaInventoryTx(tx)));
      const out = await settle([sweep, reserveAs(env.fx.buyerId, offerId, [1, 10]), reserveAs(env.fx.beneficiaryId, offerId, [5, 10])]);
      expectNoUnexpected(out.errors);
      await expectConsistent(offerId, false);
    }
  }, 120_000);
});
