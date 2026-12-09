import type { FastifyPluginAsync } from 'fastify';
import type { KpiResponse } from '@dropvault/shared';
import type { KpiService } from '../../../application/orders.services.js';
import { adminReadHooks } from '../hooks/admin-hooks.js';

/** GET /api/admin/kpi (D22): paid-but-unfulfilled and refund_failed counts for the Drops page tile. */
export const kpiRoute: FastifyPluginAsync<{ service: KpiService }> = async (app, { service }) => {
  app.get('/api/admin/kpi', { onRequest: [...adminReadHooks] }, async (_request, reply): Promise<KpiResponse> => {
    const kpi = await service.read();
    void reply.header('Cache-Control', 'no-store');
    return kpi;
  });
};
