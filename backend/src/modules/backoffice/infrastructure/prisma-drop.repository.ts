import { createDrop, setPaused } from '../../inventory/index.js';
import type { PrismaClient } from '../../../shared/db/prisma-client.js';
import type { DropRecord, DropRepository, NewDrop, Page, StockCounts } from '../application/ports.js';

interface DropRow {
  id: string; game_id: number; game_name: string; title: string; category: string; stock_type: 'pooled' | 'numbered';
  total_units: number; price_minor: bigint; currency: string; per_player_limit: number; opens_at: Date; ends_at: Date;
  paused_at: Date | null; available: number; reserved: number; sold: number;
}

function toRecord(row: DropRow): DropRecord {
  return {
    id: row.id, gameId: row.game_id, gameName: row.game_name, title: row.title, category: row.category, stockType: row.stock_type,
    totalUnits: row.total_units, priceMinor: Number(row.price_minor), currency: row.currency, perPlayerLimit: row.per_player_limit,
    opensAt: row.opens_at, endsAt: row.ends_at, pausedAt: row.paused_at, available: row.available, reserved: row.reserved, sold: row.sold,
  };
}

export class PrismaDropRepository implements DropRepository {
  constructor(private readonly prisma: PrismaClient) {}

  /** The offer, stock and units are written by the inventory's public `createDrop`; this module adds only its audit row. */
  create(drop: NewDrop, actorId: string, now: Date): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      const id = await createDrop(tx, { ...drop, createdBy: actorId });
      await tx.auditLog.create({
        data: {
          actorId, action: 'drop.create', targetType: 'offer', targetId: id, at: now,
          details: { title: drop.title, stockType: drop.stockType, totalUnits: drop.totalUnits },
        },
      });
      return id;
    });
  }

  async find(id: string): Promise<DropRecord | null> {
    const rows = await this.prisma.$queryRaw<DropRow[]>`
      SELECT o.id::text AS id, o.game_id, g.name AS game_name, o.title, o.category, o.stock_type, o.total_units, o.price_minor,
             o.currency, o.per_player_limit, o.opens_at, o.ends_at, o.paused_at, s.available, s.reserved, s.sold
      FROM offers o JOIN games g ON g.id = o.game_id JOIN offer_stock s ON s.offer_id = o.id
      WHERE o.id = ${id}::uuid`;
    return rows[0] === undefined ? null : toRecord(rows[0]);
  }

  async list(limit: number, offset: number): Promise<Page<DropRecord>> {
    const rows = await this.prisma.$queryRaw<DropRow[]>`
      SELECT o.id::text AS id, o.game_id, g.name AS game_name, o.title, o.category, o.stock_type, o.total_units, o.price_minor,
             o.currency, o.per_player_limit, o.opens_at, o.ends_at, o.paused_at, s.available, s.reserved, s.sold
      FROM offers o JOIN games g ON g.id = o.game_id JOIN offer_stock s ON s.offer_id = o.id
      ORDER BY o.opens_at DESC, o.id LIMIT ${limit} OFFSET ${offset}`;
    return { rows: rows.map(toRecord), total: await this.prisma.offer.count() };
  }

  async stock(id: string): Promise<StockCounts | null> {
    const rows = await this.prisma.$queryRaw<{ total_units: number; available: number; reserved: number; sold: number }[]>`
      SELECT total_units, available, reserved, sold FROM offer_stock WHERE offer_id = ${id}::uuid`;
    const row = rows[0];
    return row === undefined ? null : { total: row.total_units, available: row.available, reserved: row.reserved, sold: row.sold };
  }

  setPaused(id: string, paused: boolean, actorId: string, now: Date): Promise<{ pausedAt: Date | null } | null> {
    return this.prisma.$transaction(async (tx) => {
      const result = await setPaused(tx, id, paused, now);
      if (!result.found) return null;
      if (result.changed) {
        await tx.auditLog.create({
          data: { actorId, action: paused ? 'drop.pause' : 'drop.resume', targetType: 'offer', targetId: id, at: now },
        });
      }
      return { pausedAt: result.pausedAt };
    });
  }
}
