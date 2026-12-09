import { randomBytes } from 'node:crypto';
import type { PrismaClient } from '../../../src/shared/db/prisma-client.js';
import type { StockNumbers } from './meta.js';

export interface ProofGame {
  readonly gameId: number;
  readonly slug: string;
}

/** Each proof file owns one uniquely named game; every offer hangs off it, so cleanup is exact. */
export async function createProofGame(prisma: PrismaClient, tag: string): Promise<ProofGame> {
  const slug = `proof-${tag}-${randomBytes(4).toString('hex')}`;
  const game = await prisma.game.create({ data: { slug, name: slug } });
  return { gameId: game.id, slug };
}

export interface DropSpec {
  readonly title: string;
  readonly stockType: 'pooled' | 'numbered';
  readonly totalUnits: number;
  readonly perPlayerLimit: number;
}

/** A live drop (opened a minute ago, ends in an hour) with its stock row and, if numbered, its units. */
export async function createDrop(prisma: PrismaClient, game: ProofGame, spec: DropSpec, now = new Date()): Promise<string> {
  const offer = await prisma.offer.create({
    data: {
      gameId: game.gameId, title: `${game.slug} ${spec.title}`, category: 'skin', priceMinor: 500n, currency: 'USD',
      stockType: spec.stockType, totalUnits: spec.totalUnits, perPlayerLimit: spec.perPlayerLimit,
      opensAt: new Date(now.getTime() - 60_000), endsAt: new Date(now.getTime() + 3_600_000),
    },
  });
  await prisma.offerStock.create({
    data: { offerId: offer.id, totalUnits: spec.totalUnits, available: spec.totalUnits, reserved: 0, sold: 0 },
  });
  if (spec.stockType === 'numbered') {
    await prisma.unit.createMany({
      data: Array.from({ length: spec.totalUnits }, (_, i) => ({ offerId: offer.id, serial: i + 1, status: 'free' })),
    });
  }
  return offer.id;
}

/** The counters, with the invariant available + reserved + sold = total checked on the way. */
export async function readStock(prisma: PrismaClient, offerId: string): Promise<StockNumbers & { readonly total: number }> {
  const row = await prisma.offerStock.findUniqueOrThrow({ where: { offerId } });
  if (row.available + row.reserved + row.sold !== row.totalUnits) throw new Error(`stock invariant broken for ${offerId}`);
  return { total: row.totalUnits, available: row.available, reserved: row.reserved, sold: row.sold };
}

/** Deletes the game and everything under it, children first. */
export async function removeProofGame(prisma: PrismaClient, game: ProofGame): Promise<void> {
  const offerIds = (await prisma.offer.findMany({ where: { gameId: game.gameId }, select: { id: true } })).map((o) => o.id);
  const orderIds = (await prisma.order.findMany({ where: { offerId: { in: offerIds } }, select: { id: true } })).map((o) => o.id);
  await prisma.webhookDelivery.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.webhookEvent.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.giftClaim.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.receipt.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.unit.deleteMany({ where: { offerId: { in: offerIds } } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await prisma.reservation.deleteMany({ where: { offerId: { in: offerIds } } });
  await prisma.playerOfferQuota.deleteMany({ where: { offerId: { in: offerIds } } });
  await prisma.offerStock.deleteMany({ where: { offerId: { in: offerIds } } });
  await prisma.offer.deleteMany({ where: { id: { in: offerIds } } });
  await prisma.game.deleteMany({ where: { id: game.gameId } });
}
