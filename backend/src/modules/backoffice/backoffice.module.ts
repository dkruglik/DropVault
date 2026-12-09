import type { FastifyPluginAsync } from 'fastify';
import type { Clock } from '../../shared/clock/index.js';
import type { PrismaClient } from '../../shared/db/prisma-client.js';
import { CreateDropService, DropStockService, ListDropsService, SetDropPausedService } from './application/drops.services.js';
import {
  GetOrderDetailService, KpiService, ListOrdersService, OrderActionsService,
} from './application/orders.services.js';
import type { CatalogCache, KpiSource, RefundActions } from './application/ports.js';
import { PrismaDropRepository } from './infrastructure/prisma-drop.repository.js';
import { PrismaOrderReader } from './infrastructure/prisma-order.reader.js';
import { createDropRoute } from './presentation/http/routes/create-drop.route.js';
import { dropStockRoute } from './presentation/http/routes/drop-stock.route.js';
import { kpiRoute } from './presentation/http/routes/kpi.route.js';
import { listDropsRoute } from './presentation/http/routes/list-drops.route.js';
import { listOrdersRoute } from './presentation/http/routes/list-orders.route.js';
import { orderDetailRoute } from './presentation/http/routes/order-detail.route.js';
import { pauseDropRoute } from './presentation/http/routes/pause-drop.route.js';
import { refundOrderRoute } from './presentation/http/routes/refund-order.route.js';
import { resumeDropRoute } from './presentation/http/routes/resume-drop.route.js';
import { retryRefundRoute } from './presentation/http/routes/retry-refund.route.js';

export interface BackofficeModuleOptions {
  readonly prisma: PrismaClient;
  readonly clock: Clock;
  /** The catalog module: every drop write clears its metadata cache (D7). */
  readonly catalog: CatalogCache;
  /** The payments module's `refunds` (F8). */
  readonly refunds: RefundActions;
  /** The payments module's `paidUnfulfilled` (D22). */
  readonly kpi: KpiSource;
}

export interface BackofficeModule {
  /** Registers every `/api/admin/*` route. */
  readonly routes: FastifyPluginAsync;
}

/**
 * The back office composes public APIs for every write: the inventory's `createDrop` and `setPaused` (offers,
 * stock, units), the catalog's cache switch, the payments module's `refunds` and `paidUnfulfilled`. It writes
 * only its own `audit_log` rows. Documented exception (DECISIONS.md): its read models (`PrismaDropRepository`
 * find/list/stock and `PrismaOrderReader`) are read-only SQL joins over `offers`, `offer_stock`, `games`,
 * `orders`, `players` and `webhook_deliveries`, because an admin list spans several modules' tables and a
 * public reader per table would only forward the same join.
 */
export function createBackofficeModule(options: BackofficeModuleOptions): BackofficeModule {
  const { prisma, clock, catalog } = options;
  const drops = new PrismaDropRepository(prisma);
  const detail = new GetOrderDetailService(new PrismaOrderReader(prisma));
  const orders = new ListOrdersService(new PrismaOrderReader(prisma), clock);
  return {
    routes: async (app) => {
      await app.register(createDropRoute, { service: new CreateDropService(drops, catalog, clock) });
      await app.register(listDropsRoute, { service: new ListDropsService(drops, clock) });
      await app.register(dropStockRoute, { service: new DropStockService(drops, clock) });
      const pause = new SetDropPausedService(drops, catalog, clock);
      await app.register(pauseDropRoute, { service: pause });
      await app.register(resumeDropRoute, { service: pause });
      await app.register(listOrdersRoute, { service: orders });
      await app.register(orderDetailRoute, { service: detail });
      const actions = new OrderActionsService(options.refunds, detail);
      await app.register(refundOrderRoute, { service: actions });
      await app.register(retryRefundRoute, { service: actions });
      await app.register(kpiRoute, { service: new KpiService(options.kpi) });
    },
  };
}
