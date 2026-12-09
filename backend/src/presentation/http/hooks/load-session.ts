import type { FastifyRequest } from 'fastify';
import { SESSION_COOKIE } from './cookies.js';
import './security-types.js';

/** The one session lookup shared by `requireAuth` and `optionalSession`. */
export async function loadSession(request: FastifyRequest): Promise<void> {
  request.user = await request.server.security.sessionReader.read(request.cookies[SESSION_COOKIE]);
}
