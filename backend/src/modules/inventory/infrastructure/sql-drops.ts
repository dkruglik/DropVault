import { ConflictError, ValidationError } from '../../../shared/errors/index.js';
import type { DbTransaction } from '../../../shared/db/prisma-client.js';

export interface NewDropInput {
  readonly gameId: number;
  readonly title: string;
  readonly category: string;
  readonly stockType: 'pooled' | 'numbered';
  readonly totalUnits: number;
  readonly priceMinor: number;
  readonly perPlayerLimit: number;
  readonly opensAt: Date;
  readonly endsAt: Date;
  /** The admin who creates it (`offers.created_by`). */
  readonly createdBy: string;
}

/**
 * Writes one drop (D28) on the caller's transaction: `offers`, its `offer_stock` row and, for a numbered drop,
 * one `units` row per serial. The game row is locked first (`FOR NO KEY UPDATE`), so two creators of the same
 * game run one after the other and the second finds the first: the same game, title and opening time is
 * `409 DROP_EXISTS`. An unknown game is `400 VALIDATION_FAILED` on `gameId`. Returns the offer id.
 */
export async function createDrop(tx: DbTransaction, input: NewDropInput): Promise<string> {
  const game = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM games WHERE id = ${input.gameId} FOR NO KEY UPDATE`;
  if (game.length === 0) throw new ValidationError(['gameId']);
  const twin = await tx.offer.count({ where: { gameId: input.gameId, title: input.title, opensAt: input.opensAt } });
  if (twin > 0) throw new ConflictError('DROP_EXISTS', 'A drop with this game, title and opening time already exists');
  const offer = await tx.offer.create({
    data: {
      gameId: input.gameId, title: input.title, category: input.category, priceMinor: BigInt(input.priceMinor),
      stockType: input.stockType, totalUnits: input.totalUnits, perPlayerLimit: input.perPlayerLimit,
      opensAt: input.opensAt, endsAt: input.endsAt, createdBy: input.createdBy,
      stock: { create: { totalUnits: input.totalUnits, available: input.totalUnits, reserved: 0, sold: 0 } },
    },
    select: { id: true },
  });
  if (input.stockType === 'numbered') {
    await tx.unit.createMany({ data: Array.from({ length: input.totalUnits }, (_, i) => ({ offerId: offer.id, serial: i + 1 })) });
  }
  return offer.id;
}

export interface PausedResult {
  /** False when the drop does not exist. */
  readonly found: boolean;
  /** True only when this call flipped the flag. */
  readonly changed: boolean;
  readonly pausedAt: Date | null;
}

/** D21: sets or clears `offers.paused_at` on the caller's transaction; a repeat call changes nothing. */
export async function setPaused(tx: DbTransaction, offerId: string, paused: boolean, now: Date): Promise<PausedResult> {
  const changed = paused
    ? await tx.$executeRaw`UPDATE offers SET paused_at = ${now}::timestamptz WHERE id = ${offerId}::uuid AND paused_at IS NULL`
    : await tx.$executeRaw`UPDATE offers SET paused_at = NULL WHERE id = ${offerId}::uuid AND paused_at IS NOT NULL`;
  const row = await tx.offer.findUnique({ where: { id: offerId }, select: { pausedAt: true } });
  return row === null ? { found: false, changed: false, pausedAt: null } : { found: true, changed: changed > 0, pausedAt: row.pausedAt };
}
