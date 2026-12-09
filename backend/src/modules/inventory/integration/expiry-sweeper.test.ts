import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import {
  createFixture, createNumberedOffer, createOfferWithStock, createReservation, orderData, type Fixture,
} from '../../../../tests/helpers/fixtures.js';
import { HOLD_MINUTES, inventoryFor, readStock, settle, T_OPEN } from '../../../../tests/helpers/inventory.js';
import { Scheduler, type JobDefinition } from '../../../jobs/scheduler.js';
import { createLogger } from '../../../presentation/http/errors/logger.js';
import { FakeClock } from '../../../shared/clock/index.js';
import { createPrismaClient } from '../../../shared/db/prisma-client.js';

const prisma = createPrismaClient(undefined, { poolMax: 30 });
const clock = new FakeClock(T_OPEN);
const inventory = inventoryFor(prisma, clock);
const HOLD_MS = HOLD_MINUTES * 60_000;
let fx: Fixture;

beforeAll(async () => {
  fx = await createFixture(prisma, 'sweeper');
}, 60_000);
afterAll(async () => {
  await cleanupFixture(prisma, fx);
  await prisma.$disconnect();
});

function scheduler(lines: string[] = []): Scheduler {
  const stream = new Writable({ write: (c: Buffer, _e, cb) => (lines.push(c.toString()), cb()) });
  const s = new Scheduler(prisma, createLogger({ level: 'info', stream }));
  s.register(inventory.sweeperJob(5000));
  return s;
}

/** The sweeper claims every due hold in the database, so each test drains its own to keep counters exact. */
const sweep = (): ReturnType<Scheduler['tick']> => scheduler().tick('reservation-sweeper');

describe('expiry sweeper (REQ-15, F3)', () => {
  it('returns a pooled hold to stock after HOLD_MINUTES and lets another player take it', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 1, perPlayerLimit: 1 });
    clock.set(T_OPEN);
    const a = await inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 1 });
    await expect(inventory.reserve.reserve({ buyerId: fx.beneficiaryId, offerId, quantity: 1 })).rejects.toMatchObject({ code: 'SOLD_OUT' });
    clock.advance(HOLD_MS + 1000);
    expect(await sweep()).toBe('ran');
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 1, reserved: 0 });
    expect(await prisma.reservation.findUniqueOrThrow({ where: { id: a.reservationId } })).toMatchObject({ status: 'expired' });
    await expect(inventory.reserve.reserve({ buyerId: fx.beneficiaryId, offerId, quantity: 1 })).resolves.toBeDefined();
    clock.set(T_OPEN);
  });

  it('frees the serials of an expired numbered hold', async () => {
    const offerId = await createNumberedOffer(prisma, fx, 4, { perPlayerLimit: 4 });
    clock.set(T_OPEN);
    await inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 2, serials: [1, 2] });
    clock.advance(HOLD_MS + 1000);
    await sweep();
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 4, reserved: 0 });
    expect(await prisma.unit.count({ where: { offerId, status: 'free', reservationId: null } })).toBe(4);
    clock.set(T_OPEN);
  });

  it('does not release a hold before its expires_at, and the exact instant counts as expired', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 3 });
    clock.set(T_OPEN);
    await inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 1 });
    clock.advance(HOLD_MS - 1);
    await sweep();
    expect(await readStock(prisma, offerId)).toMatchObject({ reserved: 1 });
    clock.advance(1);
    await sweep();
    expect(await readStock(prisma, offerId)).toMatchObject({ reserved: 0, available: 3 });
    clock.set(T_OPEN);
  });

  it('never releases a hold twice and leaves orders alone (D39, rule 23: released means not picked again)', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 5 }, { reserved: 2 });
    const reservationId = await createReservation(prisma, fx, offerId);
    await prisma.reservation.update({ where: { id: reservationId }, data: { expiresAt: new Date(T_OPEN.getTime() - 1) } });
    const order = await prisma.order.create({ data: orderData(fx, offerId, reservationId) });
    clock.set(T_OPEN);
    await sweep();
    await sweep();
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 5, reserved: 0 });
    expect(await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({ status: 'pending_payment', paymentStatus: 'pending' });
  });

});

describe('sweeper rule-23 outcomes and single flight', () => {
  it('skips a row another transaction holds and releases it at the next run (rule 23)', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 5 }, { reserved: 2 });
    const reservationId = await createReservation(prisma, fx, offerId);
    await prisma.reservation.update({ where: { id: reservationId }, data: { expiresAt: new Date(T_OPEN.getTime() - 1) } });
    clock.set(T_OPEN);
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM reservations WHERE id = ${reservationId}::uuid FOR UPDATE`;
      expect(await sweep()).toBe('ran');
      expect(await prisma.reservation.findUniqueOrThrow({ where: { id: reservationId } })).toMatchObject({ status: 'active' });
    });
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 3, reserved: 2 });
    await sweep();
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 5, reserved: 0 });
  });

  it('rolls back, logs once and retries when a tick fails midway (rule 23)', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 5 }, { reserved: 2 });
    const reservationId = await createReservation(prisma, fx, offerId);
    await prisma.reservation.update({ where: { id: reservationId }, data: { expiresAt: new Date(T_OPEN.getTime() - 1) } });
    clock.set(T_OPEN);
    const real = inventory.sweeperJob(5000);
    let calls = 0;
    const flaky: JobDefinition = {
      ...real,
      run: async (tx) => {
        await real.run(tx);
        if (++calls === 1) throw new Error('boom');
      },
    };
    const lines: string[] = [];
    const stream = new Writable({ write: (c: Buffer, _e, cb) => (lines.push(c.toString()), cb()) });
    const s = new Scheduler(prisma, createLogger({ level: 'info', stream }));
    s.register(flaky);
    expect(await s.tick(flaky.name)).toBe('failed');
    expect(lines.filter((l) => l.includes('job tick failed'))).toHaveLength(1);
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 3, reserved: 2 });
    expect(await s.tick(flaky.name)).toBe('ran');
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 5, reserved: 0 });
  });

});

describe('sweeper single flight', () => {
  it('runs one of two parallel ticks from two schedulers and skips the other (D47 advisory lock)', async () => {
    const real = inventory.sweeperJob(5000);
    let started!: () => void;
    let release!: () => void;
    const hasStarted = new Promise<void>((r) => { started = r; });
    const gate = new Promise<void>((r) => { release = r; });
    const held: JobDefinition = { ...real, run: async (tx) => { started(); await gate; return real.run(tx); } };
    const make = (): Scheduler => { const s = new Scheduler(prisma, createLogger({ level: 'silent' })); s.register(held); return s; };
    const first = make().tick(held.name);
    await hasStarted;
    expect(await make().tick(held.name)).toBe('skipped');
    release();
    expect(await first).toBe('ran');
  });
});

describe('sweeper batches vs reservations in parallel (D44)', () => {
  it('sweeps 1200 expired holds (3 transactions) while reserves run on the same offer: no deadlock, exact counters', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 2000, perPlayerLimit: 100 }, { reserved: 1200 });
    await prisma.reservation.createMany({
      data: Array.from({ length: 1200 }, () => ({
        offerId, buyerId: fx.buyerId, beneficiaryId: fx.buyerId, quantity: 1, status: 'active',
        expiresAt: new Date(T_OPEN.getTime() - 1000),
      })),
    });
    clock.set(T_OPEN);
    const reserves = Array.from({ length: 150 }, (_, i) =>
      inventory.reserve.reserve({ buyerId: i % 2 === 0 ? fx.buyerId : fx.beneficiaryId, offerId, quantity: 1 }));
    const [tick, outcomes] = await Promise.all([sweep(), settle(reserves)]);
    expect(tick).toBe('ran');
    expect(outcomes.errors['UNEXPECTED']).toBeUndefined();
    await sweep();
    const stock = await readStock(prisma, offerId);
    const active = await prisma.reservation.aggregate({ where: { offerId, status: 'active' }, _sum: { quantity: true } });
    expect(stock.reserved).toBe(active._sum.quantity);
    expect(await prisma.reservation.count({ where: { offerId, status: 'expired' } })).toBe(1200);
  }, 120_000);
});

describe('sweeper batch per transaction (D44, D47)', () => {
  it('releases at most one batch of 500 per locked transaction and asks for another until drained', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 1200 }, { reserved: 1100 });
    await prisma.reservation.createMany({
      data: Array.from({ length: 1100 }, () => ({
        offerId, buyerId: fx.buyerId, beneficiaryId: fx.buyerId, quantity: 1, status: 'active',
        expiresAt: new Date(T_OPEN.getTime() - 1000),
      })),
    });
    clock.set(T_OPEN);
    const job = inventory.sweeperJob(5000);
    const results: unknown[] = [];
    for (let i = 0; i < 3; i += 1) results.push(await prisma.$transaction((tx) => job.run(tx)));
    expect(results).toEqual(['more', 'more', undefined]);
    expect(await prisma.reservation.count({ where: { offerId, status: 'expired' } })).toBe(1100);
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 1200, reserved: 0 });
  }, 60_000);
});

describe('lazy expiry (F1 step 2a)', () => {
  it('lets a new player take the last unit without any sweeper run', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 1, perPlayerLimit: 1 });
    clock.set(T_OPEN);
    await inventory.reserve.reserve({ buyerId: fx.buyerId, offerId, quantity: 1 });
    clock.advance(HOLD_MS + 1000);
    await expect(inventory.reserve.reserve({ buyerId: fx.beneficiaryId, offerId, quantity: 1 })).resolves.toBeDefined();
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 0, reserved: 1 });
    clock.set(T_OPEN);
  });

  it('releases 250 expired holds of an offer in 3 batches', async () => {
    const offerId = await createOfferWithStock(prisma, fx, { totalUnits: 300 }, { reserved: 250 });
    await prisma.reservation.createMany({
      data: Array.from({ length: 250 }, () => ({
        offerId, buyerId: fx.buyerId, beneficiaryId: fx.buyerId, quantity: 1, status: 'active',
        expiresAt: new Date(T_OPEN.getTime() - 1000),
      })),
    });
    clock.set(T_OPEN);
    expect(await inventory.expiry.forOfferAll(offerId)).toEqual({ released: 250, batches: 3 });
    expect(await readStock(prisma, offerId)).toMatchObject({ available: 300, reserved: 0 });
    expect(await prisma.reservation.count({ where: { offerId, status: 'expired' } })).toBe(250);
    expect(await inventory.expiry.forOfferAll(offerId)).toEqual({ released: 0, batches: 0 });
  }, 60_000);
});
