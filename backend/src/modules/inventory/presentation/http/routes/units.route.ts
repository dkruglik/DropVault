import type { FastifyPluginAsync } from 'fastify';
import { OfferIdParamsSchema, type UnitsResponse } from '@dropvault/shared';
import { optionalSession } from '../../../../../presentation/http/hooks/optional-session.js';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import type { InventoryQueryService } from '../../../application/inventory-query.service.js';

/** GET /api/offers/:id/units: every serial with its state; `mine` only for the caller's own active hold. */
export const unitsRoute: FastifyPluginAsync<{ service: InventoryQueryService }> = async (app, { service }) => {
  app.get(
    '/api/offers/:id/units',
    { preHandler: [optionalSession] },
    async (request, reply): Promise<UnitsResponse> => {
      void reply.header('Cache-Control', 'no-store');
      const { id } = parseOrThrow(OfferIdParamsSchema, request.params);
      const { value, serverNow } = await service.units(id, request.user?.id ?? null);
      return { offerId: id, units: value, serverNow: serverNow.toISOString() };
    },
  );
};
