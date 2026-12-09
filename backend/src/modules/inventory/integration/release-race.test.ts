import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import { createFixture, createNumberedOffer, createPlayers, type Fixture } from '../../../../tests/helpers/fixtures.js';
import { HOLD_MINUTES, inventoryFor, readStock, settle, T_OPEN } from '../../../../tests/helpers/inventory.js';
import { Scheduler } from '../../../jobs/scheduler.js';
import { createLogger } from '../../../presentation/http/errors/logger.js';
import { FakeClock } from '../../../shared/clock/index.js';
import { createPrismaClient } from '../../../shared/db/prisma-client.js';

const prisma = createPrismaClient(undefined, { poolMax: 30 });
const clock = new FakeClock(T_OPEN);
const inventory = inventoryFor(prisma, clock);
let fx: Fixture;
let players: string[];

beforeAll(async () => {
  fx = await createFixture(prisma, 'race');
  players = await createPlayers(prisma, fx, 6);
}, 60_000);
afterAll(async () => {
  await cleanupFixture(prisma, fx);
  await prisma.$disconnect();
});

describe('cancel vs sweeper vs reserve on one hold (D44)', () => {
  it('releases the hold exactly once and keeps the counters exact over 12 rounds', async () => {
    const scheduler = new Scheduler(prisma, createLogger({ level: 'silent' }));
    scheduler.register(inventory.sweeperJob(5000));
    for (let round = 0; round < 12; round += 1) {
      clock.set(T_OPEN);
      const offerId = await createNumberedOffer(prisma, fx, 4, { perPlayerLimit: 10 });
      const hold = await inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 2, serials: [1, 2] });
      clock.advance(HOLD_MINUTES * 60_000 + 1000);
      const outcomes = await settle([
        inventory.cancel.cancel(hold.reservationId, fx.buyerId),
        scheduler.tick('reservation-sweeper'),
        ...players.slice(0, 3).map((p) => inventory.reserve.reserve({ buyerId: p, offerId, quantity: 2, serials: [1, 2] })),
      ]);
      expect(outcomes.errors['UNEXPECTED']).toBeUndefined();
      for (const code of Object.keys(outcomes.errors)) {
        expect(['RESERVATION_NOT_ACTIVE', 'SERIAL_TAKEN']).toContain(code);
      }
      const first = await prisma.reservation.findUniqueOrThrow({ where: { id: hold.reservationId } });
      expect(['released', 'expired']).toContain(first.status);
      const stock = await readStock(prisma, offerId);
      const active = await prisma.reservation.aggregate({ where: { offerId, status: 'active' }, _sum: { quantity: true } });
      expect(stock.reserved).toBe(active._sum.quantity ?? 0);
      expect(await prisma.reservation.count({ where: { offerId, status: 'active' } })).toBeLessThanOrEqual(1);
    }
  }, 120_000);
});
