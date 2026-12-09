import type { FastifyRequest } from 'fastify';
import { SESSION_COOKIE } from '../../../../../presentation/http/hooks/cookies.js';
import { hashSessionToken } from '../../../domain/session-token.js';

export const SESSION_ACTIONS_PER_MIN = 30;

/** Rate-limit key per session (hash of the cookie, never the token), per IP without one. */
export function sessionKey(request: FastifyRequest): string {
  const token = request.cookies[SESSION_COOKIE];
  return token === undefined ? `ip:${request.ip}` : `session:${hashSessionToken(token)}`;
}
