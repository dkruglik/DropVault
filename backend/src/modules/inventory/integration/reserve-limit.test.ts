import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import {
  createFixture, createOfferWithStock, createReservation, orderData, T0, type Fixture,
} from '../../../../tests/helpers/fixtures.js';
import { inventoryFor, readStock, settle, T_OPEN } from '../../../../tests/helpers/inventory.js';
import { FakeClock } from '../../../shared/clock/index.js';
import { createPrismaClient } from '../../../shared/db/prisma-client.js';

const prisma = createPrismaClient(undefined, { poolMax: 40 });
const clock = new FakeClock(T_OPEN);
const inventory = inventoryFor(prisma, clock);
let fx: Fixture;

beforeAll(async () => {
  fx = await createFixture(prisma, 'limit');
}, 60_000);
afterAll(async () => {
  await cleanupFixture(prisma, fx);
  await prisma.$disconnect();
});

describe('per-player limit (REQ-14, D26)', () => {
  it('lets one player win exactly 2 of 20 parallel 1-unit requests at limit 2', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 30, perPlayerLimit: 2 });
    const outcomes = await settle(
      Array.from({ length: 20 }, () => inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 1 })),
    );
    expect(outcomes).toEqual({ ok: 2, errors: { LIMIT_EXCEEDED: 18 } });
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 28, reserved: 2 });
  }, 60_000);

  it('counts the gift recipient, not the buyer, and serialises parallel gifts on the recipient quota', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 30, perPlayerLimit: 2 });
    const handle = `${fx.prefix}-ben`;
    const gifts = await settle(
      Array.from({ length: 10 }, () => inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 1, recipientHandle: handle })),
    );
    expect(gifts).toEqual({ ok: 2, errors: { LIMIT_EXCEEDED: 8 } });
    // The buyer's own quota is untouched, the recipient's is used up.
    await expect(inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 2 })).resolves.toBeDefined();
    await expect(inventory.reserve.reserve({ buyerId: fx.beneficiaryId, offerId, quantity: 1 })).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED' });
    const held = await prisma.reservation.findMany({ where: { offerId, buyerId: fx.buyerId, beneficiaryId: fx.beneficiaryId } });
    expect(held).toHaveLength(2);
  }, 60_000);

  it('does not count expired or released holds, but counts active ones and confirmed orders', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 30, perPlayerLimit: 2 });
    const hold = await inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 2 });
    await expect(inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 1 })).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED' });
    await inventory.cancel.cancel(hold.reservationId, fx.buyerId);
    const second = await inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 2 });
    clock.set(new Date(second.expiresAt.getTime() + 1));
    try {
      // Lock the lapsed row so lazy expiry (SKIP LOCKED) leaves it `active`: only the
      // `expires_at > now` filter of the limit count can let this request through.
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM reservations WHERE id = ${second.reservationId}::uuid FOR UPDATE`;
        await expect(inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 2 })).resolves.toBeDefined();
        const lapsed = await prisma.reservation.findUniqueOrThrow({ where: { id: second.reservationId } });
        expect(lapsed.status).toBe('active');
      });
    } finally {
      clock.set(T_OPEN);
    }
  }, 60_000);

});

describe('what counts toward the limit (D26)', () => {
  it('counts a confirmed order of the beneficiary but not a refunded one', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 30, perPlayerLimit: 2 });
    const reservationId = await createReservation(prisma, fx, offerId);
    await prisma.reservation.update({ where: { id: reservationId }, data: { status: 'confirmed' } });
    const paid = { paymentStatus: 'succeeded', paidAt: T0, confirmedAt: T0 };
    const order = await prisma.order.create({ data: orderData(fx, offerId, reservationId, { status: 'confirmed', ...paid }) });
    await expect(inventory.reserve.reserve({ buyerId: fx.beneficiaryId, offerId, quantity: 1 })).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED' });
    await prisma.order.update({
      where: { id: order.id },
      data: { status: 'refunded', paymentStatus: 'refunded', refundReason: 'admin', refundedAt: T0 },
    });
    await expect(inventory.reserve.reserve({ buyerId: fx.beneficiaryId, offerId, quantity: 1 })).resolves.toBeDefined();
  }, 60_000);

  it('answers RECIPIENT_NOT_FOUND for an unknown handle without writing anything', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 5 });
    await expect(
      inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 1, recipientHandle: `${fx.prefix}-nobody` }),
    ).rejects.toMatchObject({ code: 'RECIPIENT_NOT_FOUND', statusCode: 404 });
    expect(await prisma.reservation.count({ where: { offerId } })).toBe(0);
  });
});
