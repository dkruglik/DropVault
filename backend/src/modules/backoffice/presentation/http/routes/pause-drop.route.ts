import type { FastifyPluginAsync } from 'fastify';
import { DropIdParamsSchema, type PauseResponse } from '@dropvault/shared';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import type { SetDropPausedService } from '../../../application/drops.services.js';
import { adminId } from '../admin-actor.js';
import { adminWriteHooks } from '../hooks/admin-hooks.js';

/** POST /api/admin/drops/:id/pause (D21): new reservations are rejected with 422 PAUSED, existing holds can still be paid. */
export const pauseDropRoute: FastifyPluginAsync<{ service: SetDropPausedService }> = async (app, { service }) => {
  app.post('/api/admin/drops/:id/pause', { onRequest: [...adminWriteHooks] }, async (request, reply): Promise<PauseResponse> => {
    const { id } = parseOrThrow(DropIdParamsSchema, request.params);
    const { pausedAt } = await service.set(id, true, adminId(request));
    void reply.header('Cache-Control', 'no-store');
    return { id, paused: pausedAt !== null, pausedAt: pausedAt?.toISOString() ?? null };
  });
};
