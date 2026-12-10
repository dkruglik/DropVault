import Fastify, { type FastifyInstance } from 'fastify';
import { createCatalogModule, type CatalogModule } from '../../src/modules/catalog/index.js';
import { registerErrorHandling } from '../../src/presentation/http/errors/error-mapper.js';
import type { Clock } from '../../src/shared/clock/index.js';
import type { PrismaClient } from '../../src/shared/db/prisma-client.js';
import { TEST_SECURITY } from './test-app.js';

/** Only the catalog module over the test database, with the module handle so tests can invalidate its cache. */
export async function buildCatalogApp(
  prisma: PrismaClient, clock: Clock,
): Promise<{ app: FastifyInstance; catalog: CatalogModule }> {
  const app = Fastify({ logger: false });
  registerErrorHandling(app);
  const catalog = createCatalogModule({ prisma, clock, log: app.log, offersRateLimitPerMin: TEST_SECURITY.offersRateLimitPerMin });
  await app.register(catalog.routes);
  await app.ready();
  return { app, catalog };
}
