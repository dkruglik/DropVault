import type { FastifyPluginAsync } from 'fastify';
import { LoginRequestSchema, type MeResponse } from '@dropvault/shared';
import { browserStateChangeHooks } from '../../../../../presentation/http/hooks/browser-state-change.js';
import { baseCookieOptions, SESSION_COOKIE } from '../../../../../presentation/http/hooks/cookies.js';
import { parseOrThrow } from '../../../../../presentation/http/validation.js';
import type { LoginService } from '../../../application/login.service.js';

export interface LoginRouteOptions {
  readonly loginService: LoginService;
  readonly secureCookies: boolean;
}

const LOGIN_ATTEMPTS_PER_MIN = 10;

function attemptKey(request: { ip: string; body?: unknown }): string {
  const handle = (request.body as { handle?: unknown } | undefined)?.handle;
  return `${request.ip}:${typeof handle === 'string' ? handle.slice(0, 100) : ''}`;
}

/** POST /api/auth/login (F9): 10 attempts per minute per IP and handle, generic 401 on failure. */
export const loginRoute: FastifyPluginAsync<LoginRouteOptions> = async (app, options) => {
  app.post(
    '/api/auth/login',
    {
      onRequest: [...browserStateChangeHooks],
      config: {
        rateLimit: { max: LOGIN_ATTEMPTS_PER_MIN, timeWindow: '1 minute', hook: 'preHandler', keyGenerator: attemptKey },
      },
    },
    async (request, reply): Promise<MeResponse> => {
      const body = parseOrThrow(LoginRequestSchema, request.body);
      const result = await options.loginService.login({ ...body, previousToken: request.cookies[SESSION_COOKIE] });
      void reply.setCookie(SESSION_COOKIE, result.token, {
        ...baseCookieOptions(options.secureCookies),
        expires: result.expiresAt,
      });
      return { user: result.user };
    },
  );
};
