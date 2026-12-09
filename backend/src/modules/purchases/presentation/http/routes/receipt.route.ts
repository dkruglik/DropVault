import type { FastifyPluginAsync } from 'fastify';
import { ReceiptIdParamsSchema, type ReceiptResponse } from '@dropvault/shared';
import { requireAuth } from '../../../../../presentation/http/hooks/require-auth.js';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import { UnauthenticatedError } from '../../../../../shared/errors/index.js';
import type { GetReceiptService } from '../../../application/purchases.services.js';
import { receiptDto } from '../purchase-dto.js';

/** GET /api/receipts/:id (REQ-24, REQ-27): beneficiary, buyer or admin; 404 otherwise. */
export const receiptRoute: FastifyPluginAsync<{ service: GetReceiptService }> = async (app, { service }) => {
  app.get('/api/receipts/:id', { preHandler: [requireAuth] }, async (request, reply): Promise<ReceiptResponse> => {
    if (request.user === null) throw new UnauthenticatedError();
    const { id } = parseOrThrow(ReceiptIdParamsSchema, request.params);
    const receipt = await service.get(id, { id: request.user.id, isAdmin: request.user.role === 'admin' });
    void reply.header('Cache-Control', 'no-store');
    return { receipt: receiptDto(receipt) };
  });
};
