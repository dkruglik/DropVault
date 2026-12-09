import type { FastifyPluginAsync } from 'fastify';
import { OfferIdParamsSchema, type OfferResponse } from '@dropvault/shared';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import type { GetOfferService } from '../../../application/get-offer.service.js';
import { toOfferDto } from '../offer-dto.js';

/** GET /api/offers/:id: one offer with fresh stock and derived state. */
export const offerDetailRoute: FastifyPluginAsync<{ service: GetOfferService }> = async (app, { service }) => {
  app.get('/api/offers/:id', async (request, reply): Promise<OfferResponse> => {
    void reply.header('Cache-Control', 'no-store');
    const { id } = parseOrThrow(OfferIdParamsSchema, request.params);
    const { offer, serverNow } = await service.get(id);
    return { offer: toOfferDto(offer), serverNow: serverNow.toISOString() };
  });
};
