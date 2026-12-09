import type { FastifyPluginAsync } from 'fastify';
import { DropIdParamsSchema, type StockResponse } from '@dropvault/shared';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import type { DropStockService } from '../../../application/drops.services.js';
import { adminReadHooks } from '../hooks/admin-hooks.js';

/** GET /api/admin/drops/:id/stock (REQ-29): live counters, `no-store`, polled every 2 s. */
export const dropStockRoute: FastifyPluginAsync<{ service: DropStockService }> = async (app, { service }) => {
  app.get('/api/admin/drops/:id/stock', { onRequest: [...adminReadHooks] }, async (request, reply): Promise<StockResponse> => {
    const { id } = parseOrThrow(DropIdParamsSchema, request.params);
    const { counts, serverNow } = await service.stock(id);
    void reply.header('Cache-Control', 'no-store');
    return { offerId: id, ...counts, serverNow: serverNow.toISOString() };
  });
};
