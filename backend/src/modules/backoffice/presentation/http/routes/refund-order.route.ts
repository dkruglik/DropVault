import type { FastifyPluginAsync } from 'fastify';
import { AdminOrderIdParamsSchema, type AdminOrderResponse } from '@dropvault/shared';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import type { OrderActionsService } from '../../../application/orders.services.js';
import { adminId } from '../admin-actor.js';
import { orderDetailDto } from '../dto.js';
import { adminWriteHooks } from '../hooks/admin-hooks.js';

/** POST /api/admin/orders/:id/refund (D23, F8): a `confirmed` order becomes `refund_pending`; anything else is `409 NOT_REFUNDABLE`. */
export const refundOrderRoute: FastifyPluginAsync<{ service: OrderActionsService }> = async (app, { service }) => {
  app.post('/api/admin/orders/:id/refund', { onRequest: [...adminWriteHooks] }, async (request, reply): Promise<AdminOrderResponse> => {
    const { id } = parseOrThrow(AdminOrderIdParamsSchema, request.params);
    const order = await service.refund(id, adminId(request));
    void reply.header('Cache-Control', 'no-store');
    return { order: orderDetailDto(order) };
  });
};
