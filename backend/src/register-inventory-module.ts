import type { FastifyInstance } from 'fastify';
import { createInventoryModule, type InventoryModule } from './modules/inventory/index.js';
import type { AppDeps } from './register-auth-module.js';

declare module 'fastify' {
  interface FastifyInstance {
    /** The inventory module handle; `payments` reuses its expiry service in the webhook path. */
    inventory: InventoryModule;
  }
}

/** Builds the inventory module, mounts its routes, and adds the sweeper to the scheduler when the server runs jobs. */
export function registerInventoryModule(app: FastifyInstance, deps: AppDeps): InventoryModule {
  const inventory = createInventoryModule({
    prisma: deps.prisma, clock: deps.clock, holdMinutes: deps.holdMinutes, log: app.log,
  });
  app.decorate('inventory', inventory);
  void app.register(inventory.routes);
  if (deps.jobs !== undefined) app.scheduler?.register(inventory.sweeperJob(deps.jobs.sweeperIntervalMs));
  return inventory;
}
