import type { FastifyPluginAsync } from 'fastify';
import { AdminOrdersQuerySchema, type AdminOrdersResponse } from '@dropvault/shared';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import type { ListOrdersService } from '../../../application/orders.services.js';
import { orderDto } from '../dto.js';
import { adminReadHooks } from '../hooks/admin-hooks.js';

/** GET /api/admin/orders?offerId&status&page&pageSize (REQ-30); `status=refund_failed` lists the orders to retry. */
export const listOrdersRoute: FastifyPluginAsync<{ service: ListOrdersService }> = async (app, { service }) => {
  app.get('/api/admin/orders', { onRequest: [...adminReadHooks] }, async (request, reply): Promise<AdminOrdersResponse> => {
    const { offerId, status, page, pageSize } = parseOrThrow(AdminOrdersQuerySchema, request.query);
    const result = await service.list({ offerId, status }, page, pageSize);
    void reply.header('Cache-Control', 'no-store');
    return {
      orders: result.orders.map(orderDto), page, pageSize, total: result.total, serverNow: result.serverNow.toISOString(),
    };
  });
};
