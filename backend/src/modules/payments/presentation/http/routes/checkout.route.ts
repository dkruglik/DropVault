import type { FastifyPluginAsync } from 'fastify';
import { ReservationIdParamsSchema, type CheckoutResponse } from '@dropvault/shared';
import { browserStateChangeHooks } from '../../../../../presentation/http/hooks/browser-state-change.js';
import { requireAuth } from '../../../../../presentation/http/hooks/require-auth.js';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import { UnauthenticatedError } from '../../../../../shared/errors/index.js';
import type { CheckoutService } from '../../../application/checkout.service.js';

/** POST /api/reservations/:id/checkout: F4, the reservation's buyer only. */
export const checkoutRoute: FastifyPluginAsync<{ service: CheckoutService }> = async (app, { service }) => {
  app.post(
    '/api/reservations/:id/checkout',
    { onRequest: [...browserStateChangeHooks], preHandler: [requireAuth] },
    async (request, reply): Promise<CheckoutResponse> => {
      if (request.user === null) throw new UnauthenticatedError();
      const { id } = parseOrThrow(ReservationIdParamsSchema, request.params);
      const result = await service.checkout(id, request.user.id);
      void reply.header('Cache-Control', 'no-store');
      return { orderId: result.orderId, redirectUrl: result.redirectUrl };
    },
  );
};
