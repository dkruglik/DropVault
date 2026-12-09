import type { FastifyRequest } from 'fastify';
import type { Role } from '../../../modules/auth/index.js';
import { ForbiddenError } from '../../../shared/errors/index.js';
import { requireAuth } from './require-auth.js';

/** 401 without a session, 403 when the player's role differs (REQ-31). */
export function requireRole(role: Role): (request: FastifyRequest) => Promise<void> {
  return async (request) => {
    await requireAuth(request);
    if (request.user?.role !== role) throw new ForbiddenError();
  };
}
