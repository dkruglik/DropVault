import type { FastifyInstance } from 'fastify';
import { createBackofficeModule } from './modules/backoffice/index.js';
import type { AppDeps } from './register-auth-module.js';

/** Mounts the `/api/admin/*` routes over the catalog and payments modules. No-op without `deps.payments` (no refunds, no KPI). */
export function registerBackofficeModule(app: FastifyInstance, deps: AppDeps): void {
  const { payments } = app;
  if (payments === undefined) return;
  const backoffice = createBackofficeModule({
    prisma: deps.prisma, clock: deps.clock, catalog: app.catalog, refunds: payments.refunds, kpi: payments.paidUnfulfilled,
  });
  void app.register(backoffice.routes);
}
