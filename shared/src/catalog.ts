import { z } from 'zod';

export const OFFER_CATEGORIES = ['currency_pack', 'skin', 'bundle', 'battle_pass'] as const;
export const DROP_STATES = ['upcoming', 'live', 'sold_out', 'ended'] as const;
export const OFFER_SORTS = ['opens_at_asc', 'opens_at_desc', 'price_asc', 'price_desc', 'title_asc'] as const;
export const STOCK_TYPES = ['pooled', 'numbered'] as const;

export const MAX_PAGE_SIZE = 100;
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_SEARCH_LENGTH = 100;
const MAX_GAME_IDS = 50;
const MAX_PAGE = 100_000;
const MAX_PRICE_MINOR = 1_000_000_000;

export const OfferCategorySchema = z.enum(OFFER_CATEGORIES);
export const DropStateSchema = z.enum(DROP_STATES);
export const OfferSortSchema = z.enum(OFFER_SORTS);

/** `gameIds` arrives as a repeated key or a comma-separated list; empty values are dropped. */
const gameIdsParam = z.preprocess(
  (value) => {
    if (value === undefined) return undefined;
    const parts = (Array.isArray(value) ? value : [value]).flatMap((v) => String(v).split(','));
    return parts.map((p) => p.trim()).filter((p) => p !== '');
  },
  z.array(z.coerce.number().int().positive()).max(MAX_GAME_IDS).optional(),
);

/** An optional query value where an empty string means "not given". */
const blankToUndefined = (value: unknown): unknown => (value === '' ? undefined : value);

const price = z.preprocess(blankToUndefined, z.coerce.number().int().min(0).max(MAX_PRICE_MINOR).optional());
const instant = z.preprocess(
  blankToUndefined,
  z.iso.datetime({ offset: true }).transform((s) => new Date(s)).optional(),
);

/**
 * Control characters never belong inside a title search, and PostgreSQL rejects NUL in text (it would be a 500).
 * Checked after `.trim()`, so leading or trailing whitespace such as a tab or newline is removed, not refused.
 */
const NO_CONTROL_CHARS = /^\P{Cc}*$/u;

/** GET /api/offers query (REQ-3). Bounds follow §3.10: page size ≤ 100, search ≤ 100 chars. */
const OffersQueryObject = z
  .object({
    q: z.preprocess(blankToUndefined, z.string().trim().max(MAX_SEARCH_LENGTH).regex(NO_CONTROL_CHARS).optional()),
    gameIds: gameIdsParam,
    category: z.preprocess(blankToUndefined, OfferCategorySchema.optional()),
    priceMin: price,
    priceMax: price,
    state: z.preprocess(blankToUndefined, DropStateSchema.optional()),
    opensFrom: instant,
    opensTo: instant,
    page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(MAX_PAGE).default(1)),
    pageSize: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE)),
    sort: z.preprocess(blankToUndefined, OfferSortSchema.default('opens_at_asc')),
  })
  .strict();

/** The plan names the param `gameIds[]`: the bracketed key is merged into `gameIds` before validation. */
function mergeBracketedGameIds(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || !('gameIds[]' in raw)) return raw;
  const { 'gameIds[]': bracketed, ...rest } = raw as Record<string, unknown>;
  const plain = (rest['gameIds'] === undefined ? [] : [rest['gameIds']]).flat();
  return { ...rest, gameIds: [...plain, ...[bracketed].flat()] };
}

const OffersQueryChecked = OffersQueryObject
  .refine((v) => v.priceMin === undefined || v.priceMax === undefined || v.priceMin <= v.priceMax, { path: ['priceMin'] })
  .refine((v) => v.opensFrom === undefined || v.opensTo === undefined || v.opensFrom <= v.opensTo, { path: ['opensFrom'] });

export const OffersQuerySchema = z.preprocess(mergeBracketedGameIds, OffersQueryChecked);

export const OfferIdParamsSchema = z.object({ id: z.uuid() }).strict();

export const GameSchema = z.object({ id: z.number().int(), slug: z.string(), name: z.string() }).strict();

export const OfferSchema = z
  .object({
    id: z.uuid(),
    game: GameSchema,
    title: z.string(),
    category: OfferCategorySchema,
    priceMinor: z.number().int().positive(),
    currency: z.string(),
    stockType: z.enum(STOCK_TYPES),
    totalUnits: z.number().int().positive(),
    perPlayerLimit: z.number().int().positive(),
    opensAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    state: DropStateSchema,
    paused: z.boolean(),
    remaining: z.number().int().min(0),
  })
  .strict();

export const GamesResponseSchema = z.object({ games: z.array(GameSchema) }).strict();
export const OffersResponseSchema = z
  .object({
    items: z.array(OfferSchema),
    total: z.number().int().min(0),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    serverNow: z.iso.datetime(),
  })
  .strict();
export const OfferResponseSchema = z.object({ offer: OfferSchema, serverNow: z.iso.datetime() }).strict();

export type OfferCategory = z.infer<typeof OfferCategorySchema>;
export type DropStateName = z.infer<typeof DropStateSchema>;
export type OfferSort = z.infer<typeof OfferSortSchema>;
export type OffersQuery = z.infer<typeof OffersQuerySchema>;
export type Game = z.infer<typeof GameSchema>;
export type OfferDto = z.infer<typeof OfferSchema>;
export type GamesResponse = z.infer<typeof GamesResponseSchema>;
export type OffersResponse = z.infer<typeof OffersResponseSchema>;
export type OfferResponse = z.infer<typeof OfferResponseSchema>;
