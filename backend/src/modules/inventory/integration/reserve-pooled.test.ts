import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import { createFixture, createOfferWithStock, createPlayers, type Fixture } from '../../../../tests/helpers/fixtures.js';
import { HOLD_MINUTES, inventoryFor, readStock, settle, T_OPEN } from '../../../../tests/helpers/inventory.js';
import { FakeClock } from '../../../shared/clock/index.js';
import { createPrismaClient } from '../../../shared/db/prisma-client.js';

const prisma = createPrismaClient(undefined, { poolMax: 40 });
const clock = new FakeClock(T_OPEN);
const inventory = inventoryFor(prisma, clock);
let fx: Fixture;
let players: string[];

beforeAll(async () => {
  fx = await createFixture(prisma, 'pooled');
  players = await createPlayers(prisma, fx, 10);
}, 60_000);
afterAll(async () => {
  await cleanupFixture(prisma, fx);
  await prisma.$disconnect();
});

describe('pooled reservation under contention (REQ-9)', () => {
  it('lets exactly 50 of 500 parallel requests from 10 players take the 50 units', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 50, perPlayerLimit: 100 });
    const requests = Array.from({ length: 500 }, (_, i) =>
      inventory.reserve.reserve({ buyerId: players[i % players.length] ?? '', offerId, quantity: 1 }),
    );
    const outcomes = await settle(requests);
    expect(outcomes).toEqual({ ok: 50, errors: { SOLD_OUT: 450 } });
    expect(await readStock(prisma, offerId)).toEqual({ total: 50, available: 0, reserved: 50, sold: 0 });
    expect(await prisma.reservation.count({ where: { offerId, status: 'active' } })).toBe(50);
  }, 60_000);

  it('holds a multi-unit request all or nothing (REQ-13) and never oversells with mixed sizes', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 5, perPlayerLimit: 100 });
    const buyer = players[0] ?? '';
    await inventory.reserve.reserve({ buyerId: buyer, offerId, quantity: 3 });
    await expect(inventory.reserve.reserve({ buyerId: buyer, offerId, quantity: 3 })).rejects.toMatchObject({ code: 'SOLD_OUT' });
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 2, reserved: 3 });
    const sizes = [2, 1, 2, 1, 1, 2, 1, 1];
    const outcomes = await settle(sizes.map((quantity, i) =>
      inventory.reserve.reserve({ buyerId: players[i % players.length] ?? '', offerId, quantity })));
    const stock = await readStock(prisma, offerId);
    expect(stock.available).toBeGreaterThanOrEqual(0);
    expect(stock.reserved).toBe(5 - stock.available);
    expect(outcomes.errors['UNEXPECTED']).toBeUndefined();
  }, 60_000);

  it('holds for HOLD_MINUTES from the clock and returns the id and server time (REQ-11)', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 3 });
    const result = await inventory.reserve.reserve({ buyerId: players[1] ?? '', offerId, quantity: 1 });
    expect(result.expiresAt.getTime() - T_OPEN.getTime()).toBe(HOLD_MINUTES * 60_000);
    expect(result.serverNow).toEqual(T_OPEN);
    const row = await prisma.reservation.findUniqueOrThrow({ where: { id: result.reservationId } });
    expect(row).toMatchObject({ status: 'active', quantity: 1, buyerId: players[1], beneficiaryId: players[1] });
    expect(row.expiresAt).toEqual(result.expiresAt);
  });

  it('leaves no trace when the request fails (the reservation row rolls back)', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 1 });
    await inventory.reserve.reserve({ buyerId: players[2] ?? '', offerId, quantity: 1 });
    await expect(inventory.reserve.reserve({ buyerId: players[3] ?? '', offerId, quantity: 1 })).rejects.toMatchObject({ code: 'SOLD_OUT' });
    expect(await prisma.reservation.count({ where: { offerId } })).toBe(1);
  });
});
