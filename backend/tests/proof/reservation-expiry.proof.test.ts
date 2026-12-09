import { afterAll, beforeAll, expect, it } from 'vitest';
import { createInventoryModule } from '../../src/modules/inventory/index.js';
import { FakeClock } from '../../src/shared/clock/index.js';
import { createDrop, createProofGame, readStock, removeProofGame, type ProofGame } from './support/drops.js';
import { config, openDb } from './support/env.js';
import { proofKpi } from './support/kpi.js';
import { recordProof } from './support/meta.js';

const prisma = openDb();
let game: ProofGame;

beforeAll(async () => {
  game = await createProofGame(prisma, 'expiry');
});

afterAll(async () => {
  await removeProofGame(prisma, game);
  await prisma.$disconnect();
});

async function buyerId(handle: string): Promise<string> {
  return (await prisma.player.findUniqueOrThrow({ where: { handle } })).id;
}

it('REQ-15: a hold past HOLD_MINUTES + 1 s returns the last unit and the next player reserves it', async (ctx) => {
  // The FakeClock starts at the real now and only this test's service uses it, so the stack's own sweeper
  // (real clock) never sees the hold as due, and the hold's rows are removed in afterAll.
  const clock = new FakeClock(new Date());
  const inventory = createInventoryModule({ prisma, clock, holdMinutes: config.holdMinutes, log: { info: () => undefined } });
  const offerId = await createDrop(prisma, game, { title: 'last unit', stockType: 'pooled', totalUnits: 1, perPlayerLimit: 1 }, clock.now());
  const [a, b] = [await buyerId('player1'), await buyerId('player2')];

  const heldByA = await inventory.reserve.reserve({ buyerId: a, offerId, quantity: 1 });
  const whileHeld = await readStock(prisma, offerId);
  const blocked = await inventory.reserve.reserve({ buyerId: b, offerId, quantity: 1 }).then(() => 'reserved', (e: { code?: string }) => e.code);

  clock.advance((config.holdMinutes * 60 + 1) * 1000);
  const released = await inventory.expiry.forOfferAll(offerId);
  const afterExpiry = await readStock(prisma, offerId);
  const heldByB = await inventory.reserve.reserve({ buyerId: b, offerId, quantity: 1 });
  const stock = await readStock(prisma, offerId);
  const kpi = await proofKpi(prisma, game);

  recordProof(ctx, {
    kpi: 'REQ-15 reservation expiry (FakeClock)', stock, orderKpi: kpi,
    details: { whileHeld, blockedWith: blocked, released: released.released, afterExpiry },
  });
  expect(heldByA.expiresAt.getTime() - clock.now().getTime()).toBe(-1000);
  expect(whileHeld).toEqual({ total: 1, available: 0, reserved: 1, sold: 0 });
  expect(blocked).toBe('SOLD_OUT');
  expect(released.released).toBe(1);
  expect(afterExpiry).toEqual({ total: 1, available: 1, reserved: 0, sold: 0 });
  expect(heldByB.reservationId).not.toBe(heldByA.reservationId);
  expect(stock).toEqual({ total: 1, available: 0, reserved: 1, sold: 0 });
  expect(kpi).toEqual({ paidUnfulfilled: 0, refundFailed: 0 });
});
