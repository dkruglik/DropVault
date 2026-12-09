import type { FastifyRequest } from 'fastify';
import { UnauthenticatedError } from '../../../shared/errors/index.js';
import { loadSession } from './load-session.js';

/** 401 unless the session cookie names a live session; sets `request.user`. */
export async function requireAuth(request: FastifyRequest): Promise<void> {
  await loadSession(request);
  if (request.user === null) throw new UnauthenticatedError();
}
