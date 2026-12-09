import type { FastifyPluginAsync } from 'fastify';
import { ReservationIdParamsSchema } from '@dropvault/shared';
import { browserStateChangeHooks } from '../../../../../presentation/http/hooks/browser-state-change.js';
import { requireAuth } from '../../../../../presentation/http/hooks/require-auth.js';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import { UnauthenticatedError } from '../../../../../shared/errors/index.js';
import type { CancelReservationService } from '../../../application/cancel-reservation.service.js';

/** DELETE /api/reservations/:id: F2, owner only. */
export const cancelRoute: FastifyPluginAsync<{ service: CancelReservationService }> = async (app, { service }) => {
  app.delete(
    '/api/reservations/:id',
    { onRequest: [...browserStateChangeHooks], preHandler: [requireAuth] },
    async (request, reply) => {
      if (request.user === null) throw new UnauthenticatedError();
      const { id } = parseOrThrow(ReservationIdParamsSchema, request.params);
      await service.cancel(id, request.user.id);
      return reply.status(204).send();
    },
  );
};
