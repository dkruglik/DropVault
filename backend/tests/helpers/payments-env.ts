import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { Scheduler } from '../../src/jobs/scheduler.js';
import { createPaymentsModule, REFUND_JOB_NAME, type PaymentProviderPort } from '../../src/modules/payments/index.js';
import { FakeClock } from '../../src/shared/clock/index.js';
import { createPrismaClient, type PrismaClient } from '../../src/shared/db/prisma-client.js';
import { cleanupFixture } from './db-cleanup.js';
import { createFixture, type Fixture } from './fixtures.js';
import { setPasswords, T_OPEN } from './inventory.js';
import { FakeProvider, paymentsDeps, placeOrder, TEST_WEBHOOK_SECRET, type Placed } from './payments.js';
import { buildTestApp } from './test-app.js';

export interface PaymentsEnv {
  readonly prisma: PrismaClient;
  readonly clock: FakeClock;
  readonly provider: FakeProvider;
  readonly fx: Fixture;
  readonly app: FastifyInstance;
  place(offerId: string, over?: { quantity?: number; serials?: number[]; gift?: boolean }): Promise<Placed>;
  /**
   * A separate "process": its own payments module and a scheduler holding only the refund job, ticked
   * by hand (no timers). Several workers over one database model several backend instances.
   */
  refundWorker(options?: { provider?: PaymentProviderPort; log?: FastifyBaseLogger; leaseMs?: number }): Scheduler;
  close(): Promise<void>;
}


/** One fixture, one FakeClock at `T_OPEN`, one FakeProvider and the real app over the test database. */
export async function paymentsEnv(tag: string, options: { leaseMs?: number } = {}): Promise<PaymentsEnv> {
  const prisma = createPrismaClient();
  const clock = new FakeClock(T_OPEN);
  const provider = new FakeProvider();
  const fx = await createFixture(prisma, tag);
  await setPasswords(prisma, [fx.buyerId, fx.beneficiaryId]);
  const app = buildTestApp(prisma, {
    clock, payments: paymentsDeps(provider, options.leaseMs === undefined ? {} : { refundLeaseMs: options.leaseMs }),
  });
  await app.ready();
  return {
    prisma, clock, provider, fx, app,
    place: (offerId, over) => placeOrder(app, prisma, fx, offerId, over),
    refundWorker: (worker = {}) => {
      const log = worker.log ?? app.log;
      const module = createPaymentsModule({
        prisma, clock, holdMinutes: 7, provider: worker.provider ?? provider, expiry: { forOfferAll: () => Promise.resolve() },
        webhook: { secret: TEST_WEBHOOK_SECRET, toleranceSeconds: 300 }, refundLeaseMs: worker.leaseMs ?? options.leaseMs ?? 30_000,
        log, kickRefunds: () => undefined,
      });
      const scheduler = new Scheduler(prisma, log);
      scheduler.register(module.refundJobDefinition(5000));
      return scheduler;
    },
    close: async () => {
      await app.close();
      await prisma.session.deleteMany({ where: { playerId: { in: [fx.buyerId, fx.beneficiaryId] } } });
      await cleanupFixture(prisma, fx);
      await prisma.$disconnect();
    },
  };
}

export const REFUND_JOB = REFUND_JOB_NAME;
