import type { FastifyInstance } from 'fastify';
import { createCatalogModule, type CatalogModule } from './modules/catalog/index.js';
import type { AppDeps } from './register-auth-module.js';

declare module 'fastify' {
  interface FastifyInstance {
    /** The catalog module handle; the back office calls `invalidateCatalogCache()` after any write. */
    catalog: CatalogModule;
  }
}

/** Builds the catalog module and mounts its public routes; the back office keeps the result to invalidate the cache. */
export function registerCatalogModule(app: FastifyInstance, deps: AppDeps): CatalogModule {
  const catalog = createCatalogModule({
    prisma: deps.prisma,
    clock: deps.clock,
    log: app.log,
    cacheTtlMs: deps.catalogCacheTtlMs,
    offersRateLimitPerMin: deps.security.offersRateLimitPerMin,
  });
  app.decorate('catalog', catalog);
  void app.register(catalog.routes);
  return catalog;
}
