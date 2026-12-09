import type { FastifyInstance, FastifyRequest } from 'fastify';
import { UnauthenticatedError } from '../../../shared/errors/index.js';
import { SESSION_COOKIE } from './cookies.js';

/** The matched route pattern, else the percent-decoded path, so `/%61pi/..` cannot dodge a prefix check. */
function pathOf(request: FastifyRequest): string {
  const raw = request.url.split('?')[0] ?? '';
  try {
    return request.routeOptions.url ?? decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** `/api/*` is the browser domain: service credentials are never accepted there (rules 41/43). */
function rejectServiceCredentials(request: FastifyRequest): void {
  if (!pathOf(request).startsWith('/api/')) return;
  if (request.headers.authorization !== undefined || request.headers['x-mockpay-signature'] !== undefined) {
    throw new UnauthenticatedError();
  }
}

/** `/internal/*` is the service domain: a browser session cookie is never accepted there. */
function rejectBrowserSessionOnInternalRoutes(request: FastifyRequest): void {
  if (!pathOf(request).startsWith('/internal/')) return;
  if (request.cookies[SESSION_COOKIE] !== undefined) throw new UnauthenticatedError();
}

export function registerCredentialSeparation(app: FastifyInstance): void {
  app.addHook('onRequest', async (request) => {
    rejectServiceCredentials(request);
    rejectBrowserSessionOnInternalRoutes(request);
  });
}
