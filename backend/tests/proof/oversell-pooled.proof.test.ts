import { afterAll, beforeAll, expect, it } from 'vitest';
import { PLAYER_HANDLES, loginPlayers, errorCode, type PlayerClient } from './support/client.js';
import { createDrop, createProofGame, readStock, removeProofGame, type ProofGame } from './support/drops.js';
import { openDb } from './support/env.js';
import { countBy, reserveAndPay, settleOrders } from './support/flow.js';
import { proofKpi } from './support/kpi.js';
import { recordProof } from './support/meta.js';

const prisma = openDb();
let game: ProofGame;
let players: PlayerClient[];

beforeAll(async () => {
  game = await createProofGame(prisma, 'oversell');
  players = await loginPlayers(PLAYER_HANDLES);
});

afterAll(async () => {
  await Promise.all(players.map((pl) => pl.logout()));
  await removeProofGame(prisma, game);
  await prisma.$disconnect();
});

it('REQ-9: 500 parallel reserve-and-pay attempts on 50 pooled units confirm exactly 50 orders', async (ctx) => {
  const offerId = await createDrop(prisma, game, { title: 'pooled 50', stockType: 'pooled', totalUnits: 50, perPlayerLimit: 100 });

  const attempts = await Promise.all(
    Array.from({ length: 500 }, (_, i) => reserveAndPay(players[i % players.length] as PlayerClient, offerId)),
  );
  const reserveOutcomes = countBy(attempts.map((a) => (a.reserve.status === 201 ? 'reserved' : errorCode(a.reserve) ?? a.reserve.status)));
  const paid = attempts.flatMap((a, i) => (a.order === undefined ? [] : [{ player: players[i % players.length] as PlayerClient, orderId: a.order.orderId }]));
  const statuses = await settleOrders(paid);
  const stock = await readStock(prisma, offerId);
  const kpi = await proofKpi(prisma, game);
  const confirmedRows = await prisma.order.count({ where: { offerId, status: 'confirmed', paymentStatus: 'succeeded' } });
  const activeHolds = await prisma.reservation.count({ where: { offerId, status: 'active' } });

  recordProof(ctx, { kpi: 'REQ-9 no oversell (pooled)', stock, orderKpi: kpi, details: { attempts: 500, reserveOutcomes, orderStatuses: statuses } });
  expect(reserveOutcomes).toEqual({ reserved: 50, SOLD_OUT: 450 });
  expect(statuses).toEqual({ confirmed: 50 });
  expect(confirmedRows).toBe(50);
  expect(activeHolds).toBe(0);
  expect(kpi).toEqual({ paidUnfulfilled: 0, refundFailed: 0 });
  expect(stock).toEqual({ total: 50, available: 0, reserved: 0, sold: 50 });
});
