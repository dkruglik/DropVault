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
  game = await createProofGame(prisma, 'serial');
  players = await loginPlayers(PLAYER_HANDLES);
});

afterAll(async () => {
  await Promise.all(players.map((pl) => pl.logout()));
  await removeProofGame(prisma, game);
  await prisma.$disconnect();
});

it('REQ-10: 20 parallel requests for serial #7 sell it once, and any-available returns another serial', async (ctx) => {
  const offerId = await createDrop(prisma, game, { title: 'numbered 10', stockType: 'numbered', totalUnits: 10, perPlayerLimit: 5 });
  const attempts = await Promise.all(
    players.flatMap((p) => [reserveAndPay(p, offerId, [7]), reserveAndPay(p, offerId, [7])].map((a) => a.then((r) => ({ p, r })))),
  );
  const outcomes = countBy(attempts.map(({ r }) => (r.reserve.status === 201 ? 'reserved' : errorCode(r.reserve) ?? r.reserve.status)));
  const winners = attempts.filter(({ r }) => r.order !== undefined);
  const statuses = await settleOrders(winners.map(({ p, r }) => ({ player: p, orderId: r.order?.orderId ?? '' })));
  const unit7 = await prisma.unit.findUniqueOrThrow({ where: { offerId_serial: { offerId, serial: 7 } } });
  const stock = await readStock(prisma, offerId);

  const anyPlayer = players[0] as PlayerClient;
  const any = await anyPlayer.post('/api/reservations', { offerId, quantity: 1 });
  const anySerials = (any.body as { serials?: number[] }).serials ?? [];
  const cancelled = any.status === 201
    ? await anyPlayer.del(`/api/reservations/${(any.body as { reservationId: string }).reservationId}`)
    : undefined;

  const limit = await limitProof();
  const kpi = await proofKpi(prisma, game);
  recordProof(ctx, {
    kpi: 'REQ-10 no double serial + REQ-14 limit', stock, orderKpi: kpi,
    details: { serialOutcomes: outcomes, orderStatuses: statuses, anySerials, limit },
  });
  expect(outcomes).toEqual({ reserved: 1, SERIAL_TAKEN: 19 });
  expect(statuses).toEqual({ confirmed: 1 });
  expect(unit7.status).toBe('sold');
  expect(await prisma.unit.count({ where: { offerId, status: 'sold' } })).toBe(1);
  expect(stock).toEqual({ total: 10, available: 9, reserved: 0, sold: 1 });
  expect(any.status).toBe(201);
  expect(anySerials).toEqual([1]); // lowest free serial: the picker orders by serial, #7 is sold
  expect(cancelled?.status).toBe(204);
  expect(kpi).toEqual({ paidUnfulfilled: 0, refundFailed: 0 });
  expect(limit.outcomes).toEqual({ reserved: 2, LIMIT_EXCEEDED: 18 });
  expect(limit.stock).toEqual({ total: 50, available: 48, reserved: 2, sold: 0 });
});

async function limitProof(): Promise<{ outcomes: Record<string, number>; stock: Awaited<ReturnType<typeof readStock>> }> {
  const offerId = await createDrop(prisma, game, { title: 'pooled limit 2', stockType: 'pooled', totalUnits: 50, perPlayerLimit: 2 });
  const player = players[1] as PlayerClient;
  const results = await Promise.all(
    Array.from({ length: 20 }, () => player.post('/api/reservations', { offerId, quantity: 1 })),
  );
  const outcomes = countBy(results.map((r) => (r.status === 201 ? 'reserved' : errorCode(r) ?? r.status)));
  return { outcomes, stock: await readStock(prisma, offerId) };
}
