import type { FastifyReply, FastifyRequest } from 'fastify';
import { ForbiddenError } from '../../../shared/errors/index.js';
import './security-types.js';

async function checkOrigin(request: FastifyRequest): Promise<void> {
  if (request.headers.origin !== request.server.security.webOrigin) {
    throw new ForbiddenError('Origin not allowed', 'ORIGIN_INVALID');
  }
}

function checkCsrfToken(request: FastifyRequest, reply: FastifyReply, done: (err?: Error) => void): void {
  request.server.csrfProtection(request, reply, done);
}

/**
 * Compose into `onRequest` of every state-changing browser route (REQ-34): the Origin must be
 * WEB_ORIGIN (403 ORIGIN_INVALID), then `X-CSRF-Token` must match the session or anonymous id
 * (403 CSRF_INVALID, mapped from the plugin's FST_CSRF_* errors).
 */
export const browserStateChangeHooks = [checkOrigin, checkCsrfToken] as const;
