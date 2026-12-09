import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import { createFixture, createOfferWithStock, T0, type Fixture } from '../../../../tests/helpers/fixtures.js';
import { inventoryFor, readStock, T_OPEN } from '../../../../tests/helpers/inventory.js';
import { FakeClock } from '../../../shared/clock/index.js';
import { createPrismaClient } from '../../../shared/db/prisma-client.js';

const prisma = createPrismaClient();
const clock = new FakeClock(T_OPEN);
const inventory = inventoryFor(prisma, clock);
let fx: Fixture;
const HOUR = 3_600_000;

beforeAll(async () => {
  fx = await createFixture(prisma, 'window');
}, 60_000);
afterAll(async () => {
  await cleanupFixture(prisma, fx);
  await prisma.$disconnect();
});

async function expectRejected(offerId: string, code: string): Promise<void> {
  await expect(inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 1 }))
    .rejects.toMatchObject({ code, statusCode: 422 });
  expect(await readStock(prisma, offerId)).toMatchObject({ available: 10, reserved: 0, sold: 0 });
  expect(await prisma.reservation.count({ where: { offerId } })).toBe(0);
}

describe('reservation window (REQ-6, D21)', () => {
  it('rejects a drop that has not opened with NOT_OPEN and leaves stock unchanged', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { opensAt: new Date(T0.getTime() + HOUR / 2) });
    await expectRejected(offerId, 'NOT_OPEN');
  });

  it('rejects an ended drop with ENDED, exactly at ends_at', async () => {
    const offerId = await createOfferWithStock(prisma, fx);
    clock.set(new Date(T0.getTime() + HOUR));
    try {
      await expectRejected(offerId, 'ENDED');
    } finally {
      clock.set(T_OPEN);
    }
  });

  it('rejects a paused drop with PAUSED and accepts it again after resume', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { pausedAt: T0 });
    await expectRejected(offerId, 'PAUSED');
    await prisma.offer.update({ where: { id: offerId }, data: { pausedAt: null } });
    await expect(inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 1 })).resolves.toBeDefined();
  });

  it('opens at opens_at exactly', async () => {
    const offerId = await createOfferWithStock(prisma, fx);
    clock.set(T0);
    try {
      await expect(inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 1 })).resolves.toBeDefined();
    } finally {
      clock.set(T_OPEN);
    }
  });

  it('answers 404 for an unknown offer', async () => {
    await expect(inventory.reserve.reserve({ buyerId: fx.buyerId, offerId: '3f1c0d52-6f0e-4d49-8f43-0d1f2f6c9a11', quantity: 1 }))
      .rejects.toMatchObject({ statusCode: 404 });
  });
});
