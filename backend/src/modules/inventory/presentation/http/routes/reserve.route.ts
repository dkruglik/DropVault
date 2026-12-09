import type { FastifyPluginAsync } from 'fastify';
import { ReserveRequestSchema, type ReserveResponse } from '@dropvault/shared';
import { browserStateChangeHooks } from '../../../../../presentation/http/hooks/browser-state-change.js';
import { requireAuth } from '../../../../../presentation/http/hooks/require-auth.js';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import { UnauthenticatedError } from '../../../../../shared/errors/index.js';
import type { ReserveService } from '../../../application/reserve.service.js';

/** POST /api/reservations: F1. The body has no expiry field (REQ-12); the hold length is server config. */
export const reserveRoute: FastifyPluginAsync<{ service: ReserveService }> = async (app, { service }) => {
  app.post(
    '/api/reservations',
    { onRequest: [...browserStateChangeHooks], preHandler: [requireAuth] },
    async (request, reply): Promise<ReserveResponse> => {
      if (request.user === null) throw new UnauthenticatedError();
      const body = parseOrThrow(ReserveRequestSchema, request.body);
      const result = await service.reserve({
        buyerId: request.user.id,
        offerId: body.offerId,
        quantity: body.quantity,
        ...(body.serials === undefined ? {} : { serials: body.serials }),
        ...(body.recipientHandle === undefined ? {} : { recipientHandle: body.recipientHandle }),
      });
      void reply.header('Cache-Control', 'no-store').status(201);
      return {
        reservationId: result.reservationId,
        expiresAt: result.expiresAt.toISOString(),
        serverNow: result.serverNow.toISOString(),
        ...(result.serials === undefined ? {} : { serials: [...result.serials] }),
      };
    },
  );
};
