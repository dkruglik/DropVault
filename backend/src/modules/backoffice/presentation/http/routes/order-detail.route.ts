import type { FastifyPluginAsync } from 'fastify';
import { AdminOrderIdParamsSchema, type AdminOrderResponse } from '@dropvault/shared';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import type { GetOrderDetailService } from '../../../application/orders.services.js';
import { orderDetailDto } from '../dto.js';
import { adminReadHooks } from '../hooks/admin-hooks.js';

/** GET /api/admin/orders/:id: serials, payment status and the webhook delivery history (D42). */
export const orderDetailRoute: FastifyPluginAsync<{ service: GetOrderDetailService }> = async (app, { service }) => {
  app.get('/api/admin/orders/:id', { onRequest: [...adminReadHooks] }, async (request, reply): Promise<AdminOrderResponse> => {
    const { id } = parseOrThrow(AdminOrderIdParamsSchema, request.params);
    const order = await service.get(id);
    void reply.header('Cache-Control', 'no-store');
    return { order: orderDetailDto(order) };
  });
};
