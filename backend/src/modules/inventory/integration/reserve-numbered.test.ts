import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import { createFixture, createNumberedOffer, createPlayers, type Fixture } from '../../../../tests/helpers/fixtures.js';
import { inventoryFor, readStock, settle, T_OPEN } from '../../../../tests/helpers/inventory.js';
import { FakeClock } from '../../../shared/clock/index.js';
import { createPrismaClient } from '../../../shared/db/prisma-client.js';

const prisma = createPrismaClient(undefined, { poolMax: 40 });
const inventory = inventoryFor(prisma, new FakeClock(T_OPEN));
let fx: Fixture;
let players: string[];
const player = (i: number): string => players[i % players.length] ?? '';

beforeAll(async () => {
  fx = await createFixture(prisma, 'numbered');
  players = await createPlayers(prisma, fx, 10);
}, 60_000);
afterAll(async () => {
  await cleanupFixture(prisma, fx);
  await prisma.$disconnect();
});

const statusOf = async (offerId: string, serial: number): Promise<string> =>
  (await prisma.unit.findUniqueOrThrow({ where: { offerId_serial: { offerId, serial } } })).status;

describe('numbered reservation (REQ-10, REQ-13)', () => {
  it('gives serial #7 to exactly one of 20 parallel requests from 10 players', async () => {
    const offerId = await createNumberedOffer(prisma, fx, 20, { perPlayerLimit: 10 });
    const outcomes = await settle(
      Array.from({ length: 20 }, (_, i) => inventory.reserve.reserve({ buyerId: player(i), offerId, quantity: 1, serials: [7] })),
    );
    expect(outcomes).toEqual({ ok: 1, errors: { SERIAL_TAKEN: 19 } });
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 19, reserved: 1 });
    expect(await statusOf(offerId, 7)).toBe('reserved');
  }, 60_000);

  it('takes [#2,#3,#4] all or nothing: #3 held elsewhere leaves #2 and #4 free', async () => {
    const offerId = await createNumberedOffer(prisma, fx, 10, { perPlayerLimit: 10 });
    await inventory.reserve.reserve({ buyerId: player(1), offerId, quantity: 1, serials: [3] });
    const err: unknown = await inventory.reserve.reserve({ buyerId: player(0), offerId, quantity: 3, serials: [2, 3, 4] })
      .catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'SERIAL_TAKEN', statusCode: 409, fields: ['3'] });
    expect(await statusOf(offerId, 2)).toBe('free');
    expect(await statusOf(offerId, 4)).toBe('free');
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 9, reserved: 1 });
    expect(await prisma.reservation.count({ where: { offerId, buyerId: player(0) } })).toBe(0);
  });

  it('gives 30 parallel "any" requests 30 distinct serials', async () => {
    const offerId = await createNumberedOffer(prisma, fx, 40, { perPlayerLimit: 10 });
    const results = await Promise.allSettled(
      Array.from({ length: 30 }, (_, i) => inventory.reserve.reserve({ buyerId: player(i), offerId, quantity: 1 })),
    );
    const serials = results.flatMap((r) => (r.status === 'fulfilled' ? (r.value.serials ?? []) : []));
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true);
    expect(new Set(serials).size).toBe(30);
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 10, reserved: 30 });
  }, 60_000);

  it('answers SOLD_OUT for "any" when fewer than requested are free, and takes none', async () => {
    const offerId = await createNumberedOffer(prisma, fx, 3, { perPlayerLimit: 10 });
    await inventory.reserve.reserve({ buyerId: player(0), offerId, quantity: 2 });
    await expect(inventory.reserve.reserve({ buyerId: player(1), offerId, quantity: 2 })).rejects.toMatchObject({ code: 'SOLD_OUT' });
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 1, reserved: 2 });
  });

  it('rejects a serial outside the drop with a validation error', async () => {
    const offerId = await createNumberedOffer(prisma, fx, 5);
    await expect(inventory.reserve.reserve({ buyerId: player(0), offerId, quantity: 1, serials: [6] }))
      .rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });
});

describe('lock order without deadlocks (D44)', () => {
  it('resolves overlapping sets [#2,#3] and [#3,#2] in parallel to one winner and one SERIAL_TAKEN', async () => {
    for (let round = 0; round < 15; round += 1) {
      const offerId = await createNumberedOffer(prisma, fx, 6, { perPlayerLimit: 10 });
      const outcomes = await settle([
        inventory.reserve.reserve({ buyerId: player(0), offerId, quantity: 2, serials: [2, 3] }),
        inventory.reserve.reserve({ buyerId: player(1), offerId, quantity: 2, serials: [3, 2] }),
      ]);
      expect(outcomes).toEqual({ ok: 1, errors: { SERIAL_TAKEN: 1 } });
      expect(await readStock(prisma, offerId)).toMatchObject({ available: 4, reserved: 2 });
    }
  }, 120_000);

  it('survives 60 parallel requests over overlapping serial sets and "any" mixed in: no deadlock, counters exact', async () => {
    const offerId = await createNumberedOffer(prisma, fx, 12, { perPlayerLimit: 10 });
    const sets = [[1, 2, 3], [3, 2, 1], [2, 4, 6], [6, 5, 4], [5, 3, 1], [12, 11, 10], [10, 1, 12]];
    const requests = Array.from({ length: 60 }, (_, i) =>
      i % 5 === 4
        ? inventory.reserve.reserve({ buyerId: player(i), offerId, quantity: 2 })
        : inventory.reserve.reserve({ buyerId: player(i), offerId, quantity: 3, serials: sets[i % sets.length] ?? [] }),
    );
    const outcomes = await settle(requests);
    expect(outcomes.errors['UNEXPECTED']).toBeUndefined();
    expect(Object.keys(outcomes.errors).every((c) => c === 'SERIAL_TAKEN' || c === 'SOLD_OUT')).toBe(true);
    const stock = await readStock(prisma, offerId);
    const units = await prisma.unit.count({ where: { offerId, status: 'reserved' } });
    expect(stock.reserved).toBe(units);
    expect(await prisma.reservation.count({ where: { offerId, status: 'active' } })).toBe(outcomes.ok);
  }, 120_000);
});
