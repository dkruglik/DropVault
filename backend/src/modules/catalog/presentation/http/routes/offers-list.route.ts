import type { FastifyPluginAsync } from 'fastify';
import { OffersQuerySchema, type OffersResponse } from '@dropvault/shared';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import type { ListOffersService } from '../../../application/list-offers.service.js';
import { toOfferDto } from '../offer-dto.js';

/** GET /api/offers: filtered, paginated catalog; metadata cached, stock fresh (D7), so never cacheable by clients. */
export const offersListRoute: FastifyPluginAsync<{ service: ListOffersService }> = async (app, { service }) => {
  app.get('/api/offers', async (request, reply): Promise<OffersResponse> => {
    void reply.header('Cache-Control', 'no-store');
    const query = parseOrThrow(OffersQuerySchema, request.query);
    const result = await service.list(query);
    return {
      items: result.items.map(toOfferDto),
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      serverNow: result.serverNow.toISOString(),
    };
  });
};
