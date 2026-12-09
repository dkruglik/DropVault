import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import { createFixture, type Fixture } from '../../../../tests/helpers/fixtures.js';
import { FakeClock } from '../../../shared/clock/index.js';
import { createPrismaClient } from '../../../shared/db/prisma-client.js';
import { SessionPurgeJob } from '../application/session-purge.job.js';
import { PrismaSessionPurgeRepository } from '../infrastructure/prisma-session-purge.repository.js';

const prisma = createPrismaClient();
const clock = new FakeClock(new Date('2026-12-09T12:00:00Z'));
let fx: Fixture;

beforeAll(async () => {
  fx = await createFixture(prisma, 'purge');
}, 60_000);
afterAll(async () => {
  await prisma.session.deleteMany({ where: { playerId: fx.buyerId } });
  await cleanupFixture(prisma, fx);
  await prisma.$disconnect();
});

async function seed(count: number, expiresAt: Date): Promise<void> {
  await prisma.session.createMany({
    data: Array.from({ length: count }, () => ({
      tokenHash: `${fx.prefix}-${randomBytes(8).toString('hex')}`, playerId: fx.buyerId, expiresAt,
    })),
  });
}

const run = (): Promise<{ deleted: number; batches: number }> =>
  prisma.$transaction((tx) => new SessionPurgeJob(new PrismaSessionPurgeRepository(tx), clock).run(), { timeout: 60_000 });
const mine = (): Promise<number> => prisma.session.count({ where: { playerId: fx.buyerId } });

describe('SessionPurgeJob', () => {
  it('deletes expired sessions in batches of 500 and never touches live ones', async () => {
    await seed(1200, new Date(clock.now().getTime() - 1000));
    await seed(3, new Date(clock.now().getTime() + 60_000));
    expect(await run()).toEqual({ deleted: 1200, batches: 3 });
    expect(await mine()).toBe(3);
  }, 60_000);

  it('leaves nothing expired due after a run, including a session expiring exactly now', async () => {
    await seed(500, clock.now());
    expect(await run()).toEqual({ deleted: 500, batches: 1 });
    expect(await prisma.session.count({ where: { playerId: fx.buyerId, expiresAt: { lte: clock.now() } } })).toBe(0);
    expect(await run()).toEqual({ deleted: 0, batches: 0 });
  });

  it('caps one run at 20 batches and finishes the backlog on the next run', async () => {
    await seed(10_600, new Date(clock.now().getTime() - 1000));
    expect(await run()).toEqual({ deleted: 10_000, batches: 20 });
    expect(await mine()).toBe(603);
    expect(await run()).toEqual({ deleted: 600, batches: 2 });
    expect(await prisma.session.count({ where: { playerId: fx.buyerId, expiresAt: { lte: clock.now() } } })).toBe(0);
  }, 120_000);

  it('purges the live ones once the clock passes their expiry', async () => {
    clock.advance(61_000);
    expect(await run()).toEqual({ deleted: 3, batches: 1 });
    expect(await mine()).toBe(0);
  });
});
