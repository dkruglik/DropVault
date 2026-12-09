import type { PrismaClient } from '../../../shared/db/prisma-client.js';
import { ServiceBusyError } from '../../../shared/errors/index.js';
import type { PaymentsTx, PaymentsUnitOfWork } from '../application/ports.js';
import { PrismaPaymentsTx } from './prisma-payments-tx.js';

/** Same limits as the inventory's unit of work: webhook bursts queue for pool connections. */
const TRANSACTION_OPTIONS = { maxWait: 15_000, timeout: 30_000 } as const;
const PRISMA_TRANSACTION_TIMEOUT = 'P2028';

/** One READ COMMITTED transaction per call; a pool or transaction timeout becomes 503 SERVICE_BUSY. */
export class PrismaPaymentsUnitOfWork implements PaymentsUnitOfWork {
  constructor(private readonly prisma: PrismaClient) {}

  async transaction<T>(work: (tx: PaymentsTx) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction((db) => work(new PrismaPaymentsTx(db)), TRANSACTION_OPTIONS);
    } catch (err) {
      if ((err as { code?: unknown } | null)?.code === PRISMA_TRANSACTION_TIMEOUT) throw new ServiceBusyError({ cause: err });
      throw err;
    }
  }
}
