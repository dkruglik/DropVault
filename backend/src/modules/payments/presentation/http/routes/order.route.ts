import type { FastifyPluginAsync } from 'fastify';
import { OrderIdParamsSchema, type OrderResponse } from '@dropvault/shared';
import { requireAuth } from '../../../../../presentation/http/hooks/require-auth.js';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import { UnauthenticatedError } from '../../../../../shared/errors/index.js';
import type { GetOrderService } from '../../../application/get-order.service.js';
import { displayStatusOf } from '../../../domain/display-status.js';

/** GET /api/orders/:id: the checkout result page's poll; buyer or beneficiary, 404 otherwise (REQ-27). */
export const orderRoute: FastifyPluginAsync<{ service: GetOrderService }> = async (app, { service }) => {
  app.get('/api/orders/:id', { preHandler: [requireAuth] }, async (request, reply): Promise<OrderResponse> => {
    if (request.user === null) throw new UnauthenticatedError();
    const { id } = parseOrThrow(OrderIdParamsSchema, request.params);
    const { order, serverNow } = await service.get(id, request.user.id);
    void reply.header('Cache-Control', 'no-store');
    return {
      order: {
        id: order.id, offerId: order.offerId, quantity: order.quantity, amountMinor: order.amountMinor,
        currency: order.currency, status: order.status, displayStatus: displayStatusOf(order.status, order.holdState),
        refundReason: order.refundReason, serials: [...order.serials], receiptId: order.receiptId,
        createdAt: order.createdAt.toISOString(), paidAt: order.paidAt?.toISOString() ?? null,
      },
      serverNow: serverNow.toISOString(),
    };
  });
};
