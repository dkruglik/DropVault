import type { FastifyInstance } from 'fastify';
import type { InventoryModule } from './modules/inventory/index.js';
import { createPaymentsModule, REFUND_JOB_NAME, type PaymentsModule } from './modules/payments/index.js';
import type { AppDeps } from './register-auth-module.js';

declare module 'fastify' {
  interface FastifyInstance {
    /** The payments module handle; the back office reads the KPI and requests refunds through it. */
    payments?: PaymentsModule;
  }
}

/** Builds the payments module over the inventory's public API, mounts its routes and the refund job. No-op without `deps.payments`. */
export function registerPaymentsModule(app: FastifyInstance, deps: AppDeps, inventory: InventoryModule): PaymentsModule | undefined {
  const config = deps.payments;
  if (config === undefined) return undefined;
  const payments = createPaymentsModule({
    prisma: deps.prisma,
    clock: deps.clock,
    holdMinutes: deps.holdMinutes,
    provider: config.provider,
    expiry: inventory.expiry,
    webhook: { secret: config.webhookSigningSecret, toleranceSeconds: config.webhookToleranceSeconds },
    refundLeaseMs: config.refundLeaseMs,
    log: app.log,
    kickRefunds: () => app.scheduler?.kick(REFUND_JOB_NAME),
  });
  app.decorate('payments', payments);
  void app.register(payments.routes);
  if (deps.jobs !== undefined) app.scheduler?.register(payments.refundJobDefinition(deps.jobs.refundRetryIntervalMs));
  return payments;
}
