import type { FastifyRequest } from 'fastify';
import { loadSession } from './load-session.js';

/** Sets `request.user` for a live session and leaves it null otherwise; never answers 401. */
export async function optionalSession(request: FastifyRequest): Promise<void> {
  await loadSession(request);
}
