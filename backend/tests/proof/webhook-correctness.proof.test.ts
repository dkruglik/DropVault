import { afterAll, beforeAll, expect, it } from 'vitest';
import { loginPlayers, type PlayerClient } from './support/client.js';
import { createDrop, createProofGame, readStock, removeProofGame, type ProofGame } from './support/drops.js';
import { openDb } from './support/env.js';
import { checkout, deliverEvents, settleOrders } from './support/flow.js';
import { proofKpi } from './support/kpi.js';
import { recordProof } from './support/meta.js';
import { pollUntil } from './support/wait.js';

const prisma = openDb();
let game: ProofGame;
let player: PlayerClient;

beforeAll(async () => {
  game = await createProofGame(prisma, 'webhook');
  [player] = await loginPlayers(['player1']) as [PlayerClient];
});

afterAll(async () => {
  await player.logout();
  await removeProofGame(prisma, game);
  await prisma.$disconnect();
});

async function outcomesOf(orderId: string, count: number): Promise<string[]> {
  return pollUntil(`${count} webhook deliveries`, async () => {
    const rows = await prisma.webhookDelivery.findMany({ where: { orderId }, orderBy: { id: 'asc' } });
    return rows.length >= count ? rows.map((r) => r.outcome) : undefined;
  });
}

it('REQ-19: succeeded x3 then failed confirms one order, sells one unit and records four deliveries', async (ctx) => {
  const offerId = await createDrop(prisma, game, { title: 'numbered 5', stockType: 'numbered', totalUnits: 5, perPlayerLimit: 5 });
  const reserve = await player.post('/api/reservations', { offerId, quantity: 1 });
  expect(reserve.status).toBe(201);
  const order = await checkout(player, (reserve.body as { reservationId: string }).reservationId);

  await deliverEvents(order.sessionId, ['payment.succeeded'], 3);
  await outcomesOf(order.orderId, 3);
  await deliverEvents(order.sessionId, ['payment.failed']);
  const history = await outcomesOf(order.orderId, 4);
  const statuses = await settleOrders([{ player, orderId: order.orderId }]);
  const stock = await readStock(prisma, offerId);
  const kpi = await proofKpi(prisma, game);
  const events = (await prisma.webhookEvent.findMany({ where: { orderId: order.orderId } })).map((e) => e.outcome).sort();
  const deliveries = await prisma.webhookDelivery.count({ where: { orderId: order.orderId } });
  const row = await prisma.order.findUniqueOrThrow({ where: { id: order.orderId } });
  const unit = await prisma.unit.count({ where: { orderId: order.orderId, status: 'sold' } });
  const receipts = await prisma.receipt.count({ where: { orderId: order.orderId } });

  recordProof(ctx, { kpi: 'REQ-19 webhook correctness', stock, orderKpi: kpi, details: { history, orderStatuses: statuses } });
  expect(history).toEqual(['applied', 'duplicate', 'duplicate', 'ignored_terminal']);
  expect(statuses).toEqual({ confirmed: 1 });
  expect(events).toEqual(['applied', 'ignored_terminal']); // webhook_events: first `succeeded`, then `failed`
  expect(deliveries).toBe(4);
  expect(row.status).toBe('confirmed');
  expect(row.paymentStatus).toBe('succeeded');
  expect(unit).toBe(1); // the sold unit points at the order
  expect(receipts).toBe(1);
  expect(kpi).toEqual({ paidUnfulfilled: 0, refundFailed: 0 });
  expect(stock).toEqual({ total: 5, available: 4, reserved: 0, sold: 1 });
});
