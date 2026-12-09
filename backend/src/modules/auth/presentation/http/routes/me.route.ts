import type { FastifyPluginAsync } from 'fastify';
import type { MeResponse } from '@dropvault/shared';
import { UnauthenticatedError } from '../../../../../shared/errors/index.js';
import { requireAuth } from '../../../../../presentation/http/hooks/require-auth.js';

/** GET /api/auth/me: the frontend's source of truth for auth state. */
export const meRoute: FastifyPluginAsync = async (app) => {
  app.get('/api/auth/me', { onRequest: [requireAuth] }, (request, reply): MeResponse => {
    void reply.header('Cache-Control', 'no-store');
    if (request.user === null) throw new UnauthenticatedError();
    const { id, handle, displayName, role } = request.user;
    return { user: { id, handle, displayName, role } };
  });
};
