import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createOfferWithStock } from '../../../../tests/helpers/fixtures.js';
import { deliver } from '../../../../tests/helpers/payments.js';
import { paymentsEnv, type PaymentsEnv } from '../../../../tests/helpers/payments-env.js';
import { PrismaPaymentsUnitOfWork } from '../infrastructure/prisma-payments-uow.js';

let env: PaymentsEnv;
beforeAll(async () => { env = await paymentsEnv('guards'); }, 60_000);
afterAll(() => env.close());

describe('order transitions are guarded by the expected state', () => {
  it('throws an invariant error instead of silently changing zero rows', async () => {
    const offerId = await createOfferWithStock(env.prisma, env.fx, { totalUnits: 5 });
    const { orderId, sessionId } = await env.place(offerId);
    await deliver(env.app, env.clock, { type: 'succeeded', sessionId, orderId });
    const uow = new PrismaPaymentsUnitOfWork(env.prisma);
    const now = env.clock.now();
    await expect(uow.transaction((tx) => tx.markFailed(orderId, now))).rejects.toThrow(/invariant/);
    await expect(uow.transaction((tx) => tx.markRefundPending(orderId, 'late_sold_out', sessionId, now))).rejects.toThrow(/invariant/);
    await expect(uow.transaction((tx) => tx.markConfirmed(orderId, { sessionId }, now))).rejects.toThrow(/invariant/);
    expect(await env.prisma.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'confirmed' });
  });
});
