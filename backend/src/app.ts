import Fastify, { type FastifyInstance } from 'fastify';
import type { DestinationStream } from 'pino';
import { frameworkErrors, registerErrorHandling } from './presentation/http/errors/error-mapper.js';
import { createLogger } from './presentation/http/errors/logger.js';
import { healthzRoute } from './presentation/http/routes/healthz.route.js';
import { registerAuthModule, type AppDeps } from './register-auth-module.js';
import { registerBackofficeModule } from './register-backoffice-module.js';
import { registerCatalogModule } from './register-catalog-module.js';
import { registerInventoryModule } from './register-inventory-module.js';
import { registerPaymentsModule } from './register-payments-module.js';
import { registerPurchasesModule } from './register-purchases-module.js';

export type { AppDeps, PaymentsDeps, PurchasesDeps, SecurityConfig } from './register-auth-module.js';

export interface BuildAppOptions {
  readonly logLevel?: string;
  readonly logStream?: DestinationStream;
  readonly trustProxy?: boolean;
  /** Database-backed modules; omitted by tests that only need the framework wiring. */
  readonly deps?: AppDeps;
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({
    loggerInstance: createLogger({
      level: options.logLevel ?? 'info',
      ...(options.logStream === undefined ? {} : { stream: options.logStream }),
    }),
    trustProxy: options.trustProxy ?? false,
    frameworkErrors,
  });
  registerErrorHandling(app);
  void app.register(healthzRoute);
  if (options.deps !== undefined) {
    registerAuthModule(app, options.deps);
    registerCatalogModule(app, options.deps);
    const inventory = registerInventoryModule(app, options.deps);
    registerPaymentsModule(app, options.deps, inventory);
    registerPurchasesModule(app, options.deps);
    registerBackofficeModule(app, options.deps);
  }
  return app;
}
