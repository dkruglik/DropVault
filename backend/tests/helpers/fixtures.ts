import { randomBytes } from 'node:crypto';
import type { PrismaClient } from '../../src/shared/db/prisma-client.js';

/** Per-file unique fixtures (rule 11): every row hangs off one game and two players with a unique prefix. */
export interface Fixture {
  readonly prefix: string;
  readonly gameId: number;
  readonly buyerId: string;
  readonly beneficiaryId: string;
}

export function uniquePrefix(tag: string): string {
  return `t-${tag}-${randomBytes(4).toString('hex')}`;
}

export async function createFixture(prisma: PrismaClient, tag: string): Promise<Fixture> {
  const prefix = uniquePrefix(tag);
  const game = await prisma.game.create({ data: { slug: prefix, name: prefix } });
  const mk = (n: string): Promise<{ id: string }> =>
    prisma.player.create({
      data: { handle: `${prefix}-${n}`, email: `${prefix}-${n}@test.local`, displayName: n, passwordHash: 'x', role: 'player' },
    });
  const [buyer, beneficiary] = [await mk('buyer'), await mk('ben')];
  return { prefix, gameId: game.id, buyerId: buyer.id, beneficiaryId: beneficiary.id };
}

const NOW = new Date('2026-12-09T12:00:00Z');
const HOUR = 3_600_000;

export function offerData(fx: Fixture, over: Record<string, unknown> = {}): Parameters<PrismaClient['offer']['create']>[0]['data'] {
  return {
    gameId: fx.gameId, title: `${fx.prefix} offer`, category: 'skin', priceMinor: 500n, stockType: 'pooled',
    totalUnits: 10, perPlayerLimit: 2, opensAt: NOW, endsAt: new Date(NOW.getTime() + HOUR), ...over,
  } as never;
}

export async function createOffer(prisma: PrismaClient, fx: Fixture, over: Record<string, unknown> = {}): Promise<string> {
  const offer = await prisma.offer.create({ data: offerData(fx, over) });
  return offer.id;
}

export async function createReservation(prisma: PrismaClient, fx: Fixture, offerId: string): Promise<string> {
  const r = await prisma.reservation.create({
    data: {
      offerId, buyerId: fx.buyerId, beneficiaryId: fx.beneficiaryId, quantity: 2, status: 'active',
      expiresAt: new Date(NOW.getTime() + HOUR),
    },
  });
  return r.id;
}

export function orderData(
  fx: Fixture, offerId: string, reservationId: string, over: Record<string, unknown> = {},
): Parameters<PrismaClient['order']['create']>[0]['data'] {
  return {
    reservationId, offerId, buyerId: fx.buyerId, beneficiaryId: fx.beneficiaryId, quantity: 2,
    unitPriceMinor: 500n, amountMinor: 1000n, status: 'pending_payment', paymentStatus: 'pending', ...over,
  } as never;
}

export const T0 = NOW;

/** An offer plus its `offer_stock` row (every counter consistent with the CHECKs); `reserved`/`sold` shrink `available`. */
export async function createOfferWithStock(
  prisma: PrismaClient, fx: Fixture, over: Record<string, unknown> = {}, counts: { reserved?: number; sold?: number } = {},
): Promise<string> {
  const id = await createOffer(prisma, fx, over);
  const total = (over['totalUnits'] as number | undefined) ?? 10;
  const { reserved = 0, sold = 0 } = counts;
  await prisma.offerStock.create({ data: { offerId: id, totalUnits: total, available: total - reserved - sold, reserved, sold } });
  return id;
}

/** Moves the counters directly (simulates a reservation or a sell-out without the inventory module). */
export async function setStockCounts(
  prisma: PrismaClient, offerId: string, counts: { reserved?: number; sold?: number },
): Promise<void> {
  const stock = await prisma.offerStock.findUniqueOrThrow({ where: { offerId } });
  const { reserved = 0, sold = 0 } = counts;
  await prisma.offerStock.update({ where: { offerId }, data: { reserved, sold, available: stock.totalUnits - reserved - sold } });
}

/** More players for parallel scenarios; handles carry the fixture prefix so `cleanupFixture` removes them. */
export async function createPlayers(prisma: PrismaClient, fx: Fixture, count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const handle = `${fx.prefix}-p${i}`;
    const player = await prisma.player.create({
      data: { handle, email: `${handle}@test.local`, displayName: handle, passwordHash: 'x', role: 'player' },
    });
    ids.push(player.id);
  }
  return ids;
}

/** A numbered offer with `total` free units (serials 1..total) and its stock row. */
export async function createNumberedOffer(
  prisma: PrismaClient, fx: Fixture, total: number, over: Record<string, unknown> = {},
): Promise<string> {
  const id = await createOfferWithStock(prisma, fx, { stockType: 'numbered', totalUnits: total, ...over });
  await prisma.unit.createMany({
    data: Array.from({ length: total }, (_, i) => ({ offerId: id, serial: i + 1, status: 'free' })),
  });
  return id;
}
