import type { FastifyPluginAsync } from 'fastify';
import type { JobDefinition } from '../../jobs/scheduler.js';
import type { Clock } from '../../shared/clock/index.js';
import type { PrismaClient } from '../../shared/db/prisma-client.js';
import { CancelReservationService } from './application/cancel-reservation.service.js';
import { InventoryQueryService } from './application/inventory-query.service.js';
import { ReleaseExpiredService } from './application/release-expired.service.js';
import { ReserveService } from './application/reserve.service.js';
import { PrismaInventoryReader } from './infrastructure/prisma-inventory.reader.js';
import { PrismaInventoryTx } from './infrastructure/prisma-inventory-tx.js';
import { PrismaInventoryUnitOfWork } from './infrastructure/prisma-inventory-uow.js';
import { cancelRoute } from './presentation/http/routes/cancel.route.js';
import { reservationRoute } from './presentation/http/routes/reservation.route.js';
import { reserveRoute } from './presentation/http/routes/reserve.route.js';
import { stockRoute } from './presentation/http/routes/stock.route.js';
import { unitsRoute } from './presentation/http/routes/units.route.js';

/** The `pg_try_advisory_xact_lock` key of the sweeper (D47); distinct from every other job. */
export const SWEEPER_LOCK_KEY = 470_200;

export interface InventoryModuleOptions {
  readonly prisma: PrismaClient;
  readonly clock: Clock;
  readonly holdMinutes: number;
  readonly log: { info(obj: object, msg: string): void };
}

export interface InventoryModule {
  /** Registers the reservation, cancel, stock and units routes. */
  readonly routes: FastifyPluginAsync;
  readonly reserve: ReserveService;
  readonly cancel: CancelReservationService;
  /** Lazy and sweeper expiry: the same service (F1 step 2a, F3); `payments` calls `forOfferAll` too. */
  readonly expiry: ReleaseExpiredService;
  /** The sweeper as a single-flight scheduler job (D47). */
  sweeperJob(intervalMs: number): JobDefinition;
}

export function createInventoryModule(options: InventoryModuleOptions): InventoryModule {
  const { prisma, clock, log } = options;
  const uow = new PrismaInventoryUnitOfWork(prisma);
  const reader = new PrismaInventoryReader(prisma);
  const expiry = new ReleaseExpiredService(uow, clock);
  const reserve = new ReserveService(reader, uow, expiry, clock, options.holdMinutes);
  const cancel = new CancelReservationService(uow, clock);
  const queries = new InventoryQueryService(reader, clock);
  return {
    reserve,
    cancel,
    expiry,
    routes: async (app) => {
      await app.register(reserveRoute, { service: reserve });
      await app.register(cancelRoute, { service: cancel });
      await app.register(reservationRoute, { service: queries });
      await app.register(stockRoute, { service: queries });
      await app.register(unitsRoute, { service: queries });
    },
    sweeperJob: (intervalMs) => ({
      name: 'reservation-sweeper',
      lockKey: SWEEPER_LOCK_KEY,
      intervalMs,
      run: async (tx): Promise<void | 'more'> => {
        const { released, more } = await expiry.sweepBatch(new PrismaInventoryTx(tx));
        if (released > 0) log.info({ released }, 'expired reservations released');
        return more ? 'more' : undefined;
      },
    }),
  };
}
