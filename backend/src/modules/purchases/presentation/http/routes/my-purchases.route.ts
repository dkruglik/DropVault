import type { FastifyPluginAsync } from 'fastify';
import { PurchasesQuerySchema, type MyPurchasesResponse } from '@dropvault/shared';
import { requireAuth } from '../../../../../presentation/http/hooks/require-auth.js';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import { UnauthenticatedError } from '../../../../../shared/errors/index.js';
import type { ListPurchasesService } from '../../../application/purchases.services.js';
import { purchaseDto } from '../purchase-dto.js';

/** GET /api/me/purchases (REQ-23): only the session player's own purchases and gifts. */
export const myPurchasesRoute: FastifyPluginAsync<{ service: ListPurchasesService }> = async (app, { service }) => {
  app.get('/api/me/purchases', { preHandler: [requireAuth] }, async (request, reply): Promise<MyPurchasesResponse> => {
    if (request.user === null) throw new UnauthenticatedError();
    const { page, pageSize } = parseOrThrow(PurchasesQuerySchema, request.query);
    const result = await service.list(request.user.id, page, pageSize);
    void reply.header('Cache-Control', 'no-store');
    return { purchases: result.purchases.map(purchaseDto), page, pageSize, hasMore: result.hasMore };
  });
};
