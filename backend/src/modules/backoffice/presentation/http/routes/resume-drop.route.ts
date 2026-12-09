import type { FastifyPluginAsync } from 'fastify';
import { DropIdParamsSchema, type PauseResponse } from '@dropvault/shared';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import type { SetDropPausedService } from '../../../application/drops.services.js';
import { adminId } from '../admin-actor.js';
import { adminWriteHooks } from '../hooks/admin-hooks.js';

/** POST /api/admin/drops/:id/resume (D21): the drop accepts new reservations again. */
export const resumeDropRoute: FastifyPluginAsync<{ service: SetDropPausedService }> = async (app, { service }) => {
  app.post('/api/admin/drops/:id/resume', { onRequest: [...adminWriteHooks] }, async (request, reply): Promise<PauseResponse> => {
    const { id } = parseOrThrow(DropIdParamsSchema, request.params);
    const { pausedAt } = await service.set(id, false, adminId(request));
    void reply.header('Cache-Control', 'no-store');
    return { id, paused: pausedAt !== null, pausedAt: pausedAt?.toISOString() ?? null };
  });
};
