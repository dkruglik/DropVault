import type { FastifyPluginAsync } from 'fastify';
import { GiftTokenParamsSchema, type ClaimGiftResponse } from '@dropvault/shared';
import { sessionRateLimitKey } from '../../../../auth/index.js';
import { browserStateChangeHooks } from '../../../../../presentation/http/hooks/browser-state-change.js';
import { requireAuth } from '../../../../../presentation/http/hooks/require-auth.js';
import { NotFoundError, UnauthenticatedError } from '../../../../../shared/errors/index.js';
import type { ClaimGiftService } from '../../../application/claim-gift.service.js';
import { purchaseDto } from '../purchase-dto.js';

const CLAIMS_PER_MIN = 20;

/**
 * POST /api/gifts/claim/:token (F7): never GET; 20 per minute per session (not per IP: players share NATs). A token of the wrong shape is a 404 like an unknown one;
 * the route logs its pattern, never the URL.
 */
export const claimGiftRoute: FastifyPluginAsync<{ service: ClaimGiftService }> = async (app, { service }) => {
  app.post(
    '/api/gifts/claim/:token',
    {
      onRequest: [...browserStateChangeHooks],
      preHandler: [requireAuth],
      config: { rateLimit: { max: CLAIMS_PER_MIN, timeWindow: '1 minute', hook: 'preHandler', keyGenerator: sessionRateLimitKey } },
    },
    async (request, reply): Promise<ClaimGiftResponse> => {
      if (request.user === null) throw new UnauthenticatedError();
      const params = GiftTokenParamsSchema.safeParse(request.params);
      if (!params.success) throw new NotFoundError();
      const purchase = await service.claim(params.data.token, request.user.id);
      void reply.header('Cache-Control', 'no-store');
      return { purchase: purchaseDto(purchase) };
    },
  );
};
