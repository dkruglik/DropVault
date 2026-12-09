import type { FastifyPluginAsync } from 'fastify';
import { AdminDropsQuerySchema, type AdminDropsResponse } from '@dropvault/shared';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import type { ListDropsService } from '../../../application/drops.services.js';
import { dropDto } from '../dto.js';
import { adminReadHooks } from '../hooks/admin-hooks.js';

/** GET /api/admin/drops: the Drops page, with live counters; polled, so never cached. */
export const listDropsRoute: FastifyPluginAsync<{ service: ListDropsService }> = async (app, { service }) => {
  app.get('/api/admin/drops', { onRequest: [...adminReadHooks] }, async (request, reply): Promise<AdminDropsResponse> => {
    const { page, pageSize } = parseOrThrow(AdminDropsQuerySchema, request.query);
    const result = await service.list(page, pageSize);
    void reply.header('Cache-Control', 'no-store');
    return { drops: result.drops.map(dropDto), page, pageSize, total: result.total, serverNow: result.serverNow.toISOString() };
  });
};
