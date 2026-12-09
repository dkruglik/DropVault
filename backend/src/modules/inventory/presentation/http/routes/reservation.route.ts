import type { FastifyPluginAsync } from 'fastify';
import { ReservationIdParamsSchema, type ReservationResponse } from '@dropvault/shared';
import { requireAuth } from '../../../../../presentation/http/hooks/require-auth.js';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import { UnauthenticatedError } from '../../../../../shared/errors/index.js';
import type { InventoryQueryService } from '../../../application/inventory-query.service.js';

/** GET /api/reservations/:id: the owner's hold, never cached. */
export const reservationRoute: FastifyPluginAsync<{ service: InventoryQueryService }> = async (app, { service }) => {
  app.get(
    '/api/reservations/:id',
    { preHandler: [requireAuth] },
    async (request, reply): Promise<ReservationResponse> => {
      if (request.user === null) throw new UnauthenticatedError();
      void reply.header('Cache-Control', 'no-store');
      const { id } = parseOrThrow(ReservationIdParamsSchema, request.params);
      const { value, serverNow } = await service.reservation(id, request.user.id);
      return {
        reservation: {
          id: value.id,
          offerId: value.offerId,
          quantity: value.quantity,
          status: value.status,
          expiresAt: value.expiresAt.toISOString(),
          ...(value.serials.length === 0 ? {} : { serials: [...value.serials] }),
        },
        serverNow: serverNow.toISOString(),
      };
    },
  );
};
