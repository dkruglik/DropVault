import type { FastifyPluginAsync } from 'fastify';
import { CreateDropRequestSchema, type AdminDropResponse } from '@dropvault/shared';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import type { CreateDropService } from '../../../application/drops.services.js';
import { adminId } from '../admin-actor.js';
import { dropDto } from '../dto.js';
import { adminWriteHooks } from '../hooks/admin-hooks.js';

/** POST /api/admin/drops (F8, D28): creates an offer with its stock and units. */
export const createDropRoute: FastifyPluginAsync<{ service: CreateDropService }> = async (app, { service }) => {
  app.post('/api/admin/drops', { onRequest: [...adminWriteHooks] }, async (request, reply): Promise<AdminDropResponse> => {
    const body = parseOrThrow(CreateDropRequestSchema, request.body);
    const drop = await service.create(
      { ...body, opensAt: new Date(body.opensAt), endsAt: new Date(body.endsAt) },
      adminId(request),
    );
    void reply.code(201).header('Cache-Control', 'no-store');
    return { drop: dropDto(drop) };
  });
};
