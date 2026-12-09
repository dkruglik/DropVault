import type { FastifyPluginAsync } from 'fastify';
import { OfferIdParamsSchema, type StockResponse } from '@dropvault/shared';
import { optionalSession } from '../../../../../presentation/http/hooks/optional-session.js';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import type { InventoryQueryService } from '../../../application/inventory-query.service.js';

/** GET /api/offers/:id/stock: live counters straight from the database, never cached (D7, D10). */
export const stockRoute: FastifyPluginAsync<{ service: InventoryQueryService }> = async (app, { service }) => {
  app.get(
    '/api/offers/:id/stock',
    { preHandler: [optionalSession] },
    async (request, reply): Promise<StockResponse> => {
      void reply.header('Cache-Control', 'no-store');
      const { id } = parseOrThrow(OfferIdParamsSchema, request.params);
      const { value, serverNow } = await service.stock(id);
      return { offerId: id, ...value, serverNow: serverNow.toISOString() };
    },
  );
};
