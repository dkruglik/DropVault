import type { PrismaClient } from '../../src/shared/db/prisma-client.js';
import type { Fixture } from './fixtures.js';

/** Deletes everything a fixture created, children first, before the connection closes. */
export async function cleanupFixture(prisma: PrismaClient, fx: Fixture): Promise<void> {
  const players = [fx.buyerId, fx.beneficiaryId];
  const offerIds = (await prisma.offer.findMany({ where: { gameId: fx.gameId }, select: { id: true } })).map((o) => o.id);
  const orderIds = (await prisma.order.findMany({ where: { offerId: { in: offerIds } }, select: { id: true } })).map((o) => o.id);
  await prisma.webhookDelivery.deleteMany({ where: { OR: [{ orderId: { in: orderIds } }, { providerEventId: { startsWith: fx.prefix } }] } });
  await prisma.webhookEvent.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.giftClaim.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.receipt.deleteMany({ where: { orderId: { in: orderIds } } });
  await prisma.unit.deleteMany({ where: { offerId: { in: offerIds } } });
  await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
  await prisma.reservation.deleteMany({ where: { offerId: { in: offerIds } } });
  await prisma.playerOfferQuota.deleteMany({ where: { offerId: { in: offerIds } } });
  await prisma.offerStock.deleteMany({ where: { offerId: { in: offerIds } } });
  await prisma.offer.deleteMany({ where: { id: { in: offerIds } } });
  await prisma.player.deleteMany({ where: { OR: [{ id: { in: players } }, { handle: { startsWith: fx.prefix } }] } });
  await prisma.game.deleteMany({ where: { id: fx.gameId } });
}
