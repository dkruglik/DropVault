import type { FastifyPluginAsync } from 'fastify';
import type { Clock } from '../../shared/clock/index.js';
import type { PrismaClient } from '../../shared/db/prisma-client.js';
import { GetOfferService } from './application/get-offer.service.js';
import { ListGamesService } from './application/list-games.service.js';
import { ListOffersService } from './application/list-offers.service.js';
import type { CatalogLogger, OfferMetadata } from './application/ports.js';
import { PrismaGameRepository } from './infrastructure/prisma-game.repository.js';
import { PrismaOfferMetadataRepository } from './infrastructure/prisma-offer-metadata.repository.js';
import { PrismaOfferStockReader } from './infrastructure/prisma-offer-stock.reader.js';
import { TtlLruCache } from './infrastructure/ttl-lru-cache.js';
import { gamesRoute } from './presentation/http/routes/games.route.js';
import { offerDetailRoute } from './presentation/http/routes/offer-detail.route.js';
import { offersListRoute } from './presentation/http/routes/offers-list.route.js';

/** D7: metadata cache of at most 200 keys with a 30 s TTL. */
export const CATALOG_CACHE_TTL_MS = 30_000;
export const CATALOG_CACHE_MAX_KEYS = 200;

export interface CatalogModuleOptions {
  readonly prisma: PrismaClient;
  readonly clock: Clock;
  readonly log: CatalogLogger;
}

export interface CatalogModule {
  /** Registers the three catalog routes. */
  readonly routes: FastifyPluginAsync;
  /** Drops every cached metadata list; the back office calls it after any write (D7, REQ-7). */
  invalidateCatalogCache(): void;
}

export function createCatalogModule(options: CatalogModuleOptions): CatalogModule {
  const { prisma, clock, log } = options;
  const metadata = new PrismaOfferMetadataRepository(prisma);
  const stock = new PrismaOfferStockReader(prisma);
  const cache = new TtlLruCache<readonly OfferMetadata[]>(clock, CATALOG_CACHE_TTL_MS, CATALOG_CACHE_MAX_KEYS);
  const listOffers = new ListOffersService(metadata, stock, cache, clock, log);
  const getOffer = new GetOfferService(metadata, stock, clock, log);
  const listGames = new ListGamesService(new PrismaGameRepository(prisma));
  return {
    routes: async (app) => {
      await app.register(gamesRoute, { service: listGames });
      await app.register(offersListRoute, { service: listOffers });
      await app.register(offerDetailRoute, { service: getOffer });
    },
    invalidateCatalogCache: () => cache.clear(),
  };
}
