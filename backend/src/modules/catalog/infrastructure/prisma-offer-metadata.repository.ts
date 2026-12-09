import { Prisma } from '../../../generated/prisma/client.js';
import type { PrismaClient } from '../../../shared/db/prisma-client.js';
import type { MetadataFilter, OfferCategory, OfferMetadata, OfferMetadataRepository, OfferSort } from '../application/ports.js';

interface OfferRow {
  id: string;
  gameId: number;
  gameSlug: string;
  gameName: string;
  title: string;
  category: string;
  priceMinor: bigint;
  currency: string;
  stockType: string;
  totalUnits: number;
  perPlayerLimit: number;
  opensAt: Date;
  endsAt: Date;
  pausedAt: Date | null;
}

const SELECT = Prisma.sql`
  SELECT o.id, o.game_id AS "gameId", g.slug AS "gameSlug", g.name AS "gameName", o.title, o.category,
         o.price_minor AS "priceMinor", o.currency, o.stock_type AS "stockType", o.total_units AS "totalUnits",
         o.per_player_limit AS "perPlayerLimit", o.opens_at AS "opensAt", o.ends_at AS "endsAt", o.paused_at AS "pausedAt"
  FROM offers o JOIN games g ON g.id = o.game_id`;

/** Fixed fragments only: the sort key comes from a closed enum, never from the request text. */
const ORDER: Record<OfferSort, Prisma.Sql> = {
  opens_at_asc: Prisma.sql`ORDER BY o.opens_at ASC, o.id ASC`,
  opens_at_desc: Prisma.sql`ORDER BY o.opens_at DESC, o.id ASC`,
  price_asc: Prisma.sql`ORDER BY o.price_minor ASC, o.id ASC`,
  price_desc: Prisma.sql`ORDER BY o.price_minor DESC, o.id ASC`,
  title_asc: Prisma.sql`ORDER BY o.title ASC, o.id ASC`,
};

const escapeLike = (text: string): string => text.replace(/[\\%_]/g, (c) => `\\${c}`);

function conditions(filter: MetadataFilter): Prisma.Sql[] {
  const out: Prisma.Sql[] = [];
  if (filter.q !== undefined && filter.q !== '') out.push(Prisma.sql`o.title ILIKE ${`%${escapeLike(filter.q)}%`}`);
  if (filter.gameIds !== undefined && filter.gameIds.length > 0) out.push(Prisma.sql`o.game_id IN (${Prisma.join([...filter.gameIds])})`);
  if (filter.category !== undefined) out.push(Prisma.sql`o.category = ${filter.category}`);
  if (filter.priceMin !== undefined) out.push(Prisma.sql`o.price_minor >= ${BigInt(filter.priceMin)}`);
  if (filter.priceMax !== undefined) out.push(Prisma.sql`o.price_minor <= ${BigInt(filter.priceMax)}`);
  if (filter.opensFrom !== undefined) out.push(Prisma.sql`o.opens_at >= ${filter.opensFrom}`);
  if (filter.opensTo !== undefined) out.push(Prisma.sql`o.opens_at < ${filter.opensTo}`);
  return out;
}

function toMetadata(row: OfferRow): OfferMetadata {
  return {
    id: row.id,
    game: { id: row.gameId, slug: row.gameSlug, name: row.gameName },
    title: row.title,
    category: row.category as OfferCategory,
    priceMinor: Number(row.priceMinor),
    currency: row.currency,
    stockType: row.stockType as OfferMetadata['stockType'],
    totalUnits: row.totalUnits,
    perPlayerLimit: row.perPlayerLimit,
    opensAt: row.opensAt,
    endsAt: row.endsAt,
    paused: row.pausedAt !== null,
  };
}

export class PrismaOfferMetadataRepository implements OfferMetadataRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findMatching(filter: MetadataFilter): Promise<OfferMetadata[]> {
    const where = conditions(filter);
    const clause = where.length === 0 ? Prisma.empty : Prisma.sql`WHERE ${Prisma.join(where, ' AND ')}`;
    const rows = await this.prisma.$queryRaw<OfferRow[]>`${SELECT} ${clause} ${ORDER[filter.sort]}`;
    return rows.map(toMetadata);
  }

  async findById(id: string): Promise<OfferMetadata | null> {
    const rows = await this.prisma.$queryRaw<OfferRow[]>`${SELECT} WHERE o.id = ${id}::uuid`;
    const [row] = rows;
    return row === undefined ? null : toMetadata(row);
  }
}
