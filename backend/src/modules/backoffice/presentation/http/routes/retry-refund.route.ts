import type { FastifyPluginAsync } from 'fastify';
import { AdminOrderIdParamsSchema, type AdminOrderResponse } from '@dropvault/shared';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import type { OrderActionsService } from '../../../application/orders.services.js';
import { adminId } from '../admin-actor.js';
import { orderDetailDto } from '../dto.js';
import { adminWriteHooks } from '../hooks/admin-hooks.js';

/** POST /api/admin/orders/:id/refund-retry (F8): a `refund_failed` order becomes `refund_pending` with attempts reset; anything else is `409 NOT_REFUNDABLE`. */
export const retryRefundRoute: FastifyPluginAsync<{ service: OrderActionsService }> = async (app, { service }) => {
  app.post('/api/admin/orders/:id/refund-retry', { onRequest: [...adminWriteHooks] }, async (request, reply): Promise<AdminOrderResponse> => {
    const { id } = parseOrThrow(AdminOrderIdParamsSchema, request.params);
    const order = await service.retryRefund(id, adminId(request));
    void reply.header('Cache-Control', 'no-store');
    return { order: orderDetailDto(order) };
  });
};
