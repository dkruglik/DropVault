import type { PrismaClient } from '../../../shared/db/prisma-client.js';
import { ServiceBusyError } from '../../../shared/errors/index.js';
import type { InventoryTx, InventoryUnitOfWork } from '../application/ports.js';
import { PrismaInventoryTx } from './prisma-inventory-tx.js';

/** A burst of parallel reservations queues for pool connections, so the wait and run limits are generous. */
const TRANSACTION_OPTIONS = { maxWait: 15_000, timeout: 30_000 } as const;

/** Prisma's "transaction API error": the pool wait or the transaction time ran out. */
const PRISMA_TRANSACTION_TIMEOUT = 'P2028';

/**
 * One READ COMMITTED transaction per call. A pool or transaction timeout becomes 503 SERVICE_BUSY;
 * a Postgres deadlock or serialization error still propagates (500 + log).
 */
export class PrismaInventoryUnitOfWork implements InventoryUnitOfWork {
  constructor(private readonly prisma: PrismaClient) {}

  async transaction<T>(work: (tx: InventoryTx) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction((db) => work(new PrismaInventoryTx(db)), TRANSACTION_OPTIONS);
    } catch (err) {
      if ((err as { code?: unknown } | null)?.code === PRISMA_TRANSACTION_TIMEOUT) throw new ServiceBusyError({ cause: err });
      throw err;
    }
  }
}
