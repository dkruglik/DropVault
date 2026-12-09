import type { FastifyBaseLogger, FastifyPluginAsync } from 'fastify';
import type { JobDefinition } from '../../jobs/scheduler.js';
import type { Clock } from '../../shared/clock/index.js';
import type { PrismaClient } from '../../shared/db/prisma-client.js';
import { CheckoutService } from './application/checkout.service.js';
import { GetOrderService } from './application/get-order.service.js';
import { LatePaymentPolicy } from './application/late-payment.policy.js';
import { PaidUnfulfilledQuery } from './application/paid-unfulfilled.query.js';
import type { PaymentProviderPort } from './application/ports.js';
import { ProcessWebhookService, type AfterCommit, type HoldExpiry } from './application/process-webhook.service.js';
import { RefundJob } from './application/refund.job.js';
import { RefundOrderService } from './application/refund-order.service.js';
import { PrismaPaymentsUnitOfWork } from './infrastructure/prisma-payments-uow.js';
import { PrismaKpiReader, PrismaOrderReader, PrismaPaymentsStore } from './infrastructure/prisma-readers.js';
import { PrismaRefundStore } from './infrastructure/sql-refunds.js';
import { checkoutRoute } from './presentation/http/routes/checkout.route.js';
import { orderRoute } from './presentation/http/routes/order.route.js';
import { webhookRoute } from './presentation/http/routes/webhook.route.js';

/** The `pg_try_advisory_xact_lock` key of the refund job (D47); distinct from every other job. */
export const REFUND_LOCK_KEY = 470_300;
export const REFUND_JOB_NAME = 'refund';

export interface PaymentsModuleOptions {
  readonly prisma: PrismaClient;
  readonly clock: Clock;
  readonly holdMinutes: number;
  readonly provider: PaymentProviderPort;
  /** Inventory's lazy expiry (F5 step 1a). */
  readonly expiry: HoldExpiry;
  readonly webhook: { readonly secret: string; readonly toleranceSeconds: number };
  readonly refundLeaseMs: number;
  readonly log: FastifyBaseLogger;
  /** Called after a commit that made an order `refund_pending` (D43); the server wires it to the scheduler. */
  readonly kickRefunds: () => void;
}

export interface PaymentsModule {
  readonly routes: FastifyPluginAsync;
  readonly checkout: CheckoutService;
  readonly webhook: ProcessWebhookService;
  readonly refundJob: RefundJob;
  /** Admin refund and Retry refund (F8); the back-office routes call it. */
  readonly refunds: RefundOrderService;
  readonly paidUnfulfilled: PaidUnfulfilledQuery;
  /** The refund job as a single-flight scheduler job (D43, D47). */
  refundJobDefinition(intervalMs: number): JobDefinition;
}

export function createPaymentsModule(options: PaymentsModuleOptions): PaymentsModule {
  const { prisma, clock } = options;
  const uow = new PrismaPaymentsUnitOfWork(prisma);
  const store = new PrismaPaymentsStore(prisma);
  const after: AfterCommit = { refundDue: options.kickRefunds };
  const late = new LatePaymentPolicy(options.holdMinutes);
  const checkout = new CheckoutService(uow, store, options.provider, clock);
  const webhook = new ProcessWebhookService(uow, store, options.expiry, late, clock, after);
  const orders = new GetOrderService(new PrismaOrderReader(prisma), clock);
  const refundJob = new RefundJob(new PrismaRefundStore(prisma), options.provider, clock, options.refundLeaseMs, options.log);
  const signature = { ...options.webhook, clock };
  return {
    checkout,
    webhook,
    refundJob,
    refunds: new RefundOrderService(uow, clock, after),
    paidUnfulfilled: new PaidUnfulfilledQuery(new PrismaKpiReader(prisma), clock),
    routes: async (app) => {
      await app.register(checkoutRoute, { service: checkout });
      await app.register(orderRoute, { service: orders });
      await app.register(webhookRoute, { service: webhook, signature });
    },
    refundJobDefinition: (intervalMs) => ({
      name: REFUND_JOB_NAME,
      lockKey: REFUND_LOCK_KEY,
      intervalMs,
      run: (tx) => refundJob.claim(new PrismaRefundStore(tx)),
      afterCommit: () => refundJob.process(),
    }),
  };
}
