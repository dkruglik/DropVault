import type { FastifyInstance } from 'fastify';
import { createPurchasesModule, type PurchasesModule } from './modules/purchases/index.js';
import type { AppDeps } from './register-auth-module.js';

declare module 'fastify' {
  interface FastifyInstance {
    /** The purchases module handle (tests tick the outbox through it). */
    purchases?: PurchasesModule;
  }
}

/** Builds the purchases module, mounts its routes and the gift email outbox job. No-op without `deps.purchases`. */
export function registerPurchasesModule(app: FastifyInstance, deps: AppDeps): PurchasesModule | undefined {
  const config = deps.purchases;
  if (config === undefined) return undefined;
  const purchases = createPurchasesModule({
    prisma: deps.prisma, clock: deps.clock, email: config.email, webOrigin: deps.security.webOrigin,
    giftClaimTtlHours: config.giftClaimTtlHours, log: app.log,
  });
  app.decorate('purchases', purchases);
  void app.register(purchases.routes);
  if (deps.jobs?.emailOutboxIntervalMs !== undefined) {
    app.scheduler?.register(purchases.giftEmailJobDefinition(deps.jobs.emailOutboxIntervalMs));
  }
  return purchases;
}
