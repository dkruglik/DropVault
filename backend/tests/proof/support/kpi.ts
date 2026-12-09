import type { PrismaClient } from '../../../src/shared/db/prisma-client.js';
import type { ProofGame } from './drops.js';

/**
 * D22 KPI scoped to one proof's offers. Stricter than the global query: the 60 s grace is not applied,
 * so any order that took money and is waiting for a late-payment refund counts.
 */
export async function proofKpi(prisma: PrismaClient, game: ProofGame): Promise<{ paidUnfulfilled: number; refundFailed: number }> {
  const offer = { gameId: game.gameId };
  const [paidUnfulfilled, refundFailed] = await Promise.all([
    prisma.order.count({
      where: {
        offer, paymentStatus: 'succeeded', status: { in: ['refund_pending', 'refund_failed'] },
        refundReason: { in: ['late_sold_out', 'late_ended', 'late_limit'] },
      },
    }),
    prisma.order.count({ where: { offer, status: 'refund_failed' } }),
  ]);
  return { paidUnfulfilled, refundFailed };
}
