import { createHmac } from 'node:crypto';
import cookie from '@fastify/cookie';
import csrfProtection from '@fastify/csrf-protection';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import type { Clock } from '../../../shared/clock/index.js';
import type { SessionReader } from '../../../modules/auth/index.js';
import { baseCookieOptions, csrfSubjectOf } from './cookies.js';
import { registerCredentialSeparation } from './credential-separation.js';
import './security-types.js';

export interface AppHooksOptions {
  readonly sessionReader: SessionReader;
  readonly webOrigin: string;
  readonly cookieSecret: string;
  readonly secureCookies: boolean;
  readonly clock: Clock;
}

/**
 * App-wide security wiring, registered once from app.ts: cookies, CSRF (token bound to the
 * session or `dv_anon`, D41), opt-in rate limiting, and credential separation across prefixes.
 * Cross-module per-route helpers (`requireAuth`, `browserStateChangeHooks`, ...) are composed by routes.
 */
export function registerAppHooks(app: FastifyInstance, options: AppHooksOptions): void {
  app.decorate('security', {
    sessionReader: options.sessionReader,
    webOrigin: new URL(options.webOrigin).origin,
    secureCookies: options.secureCookies,
    clock: options.clock,
  });
  app.decorateRequest('user', null);
  void app.register(cookie, { secret: options.cookieSecret });
  void app.register(csrfProtection, {
    cookieOpts: { ...baseCookieOptions(options.secureCookies), signed: true },
    getUserInfo: (request) => csrfSubjectOf(request) ?? 'none',
    csrfOpts: { hmacKey: createHmac('sha256', options.cookieSecret).update('dv-csrf').digest('hex') },
  });
  void app.register(rateLimit, { global: false });
  registerCredentialSeparation(app);
}
