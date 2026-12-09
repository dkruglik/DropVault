import type { FastifyPluginAsync } from 'fastify';
import { browserStateChangeHooks } from '../../../../../presentation/http/hooks/browser-state-change.js';
import { SESSION_COOKIE, baseCookieOptions } from '../../../../../presentation/http/hooks/cookies.js';
import { requireAuth } from '../../../../../presentation/http/hooks/require-auth.js';
import { UnauthenticatedError } from '../../../../../shared/errors/index.js';
import type { LogoutAllService } from '../../../application/logout-all.service.js';
import { SESSION_ACTIONS_PER_MIN, sessionKey } from '../hooks/session-rate-limit-key.js';

export interface LogoutAllRouteOptions {
  readonly service: LogoutAllService;
  readonly secureCookies: boolean;
}

/** POST /api/auth/logout-all: revokes every session of the player; 30 per minute per session (rule 41). */
export const logoutAllRoute: FastifyPluginAsync<LogoutAllRouteOptions> = async (app, options) => {
  app.post(
    '/api/auth/logout-all',
    {
      onRequest: [...browserStateChangeHooks],
      preHandler: [requireAuth],
      config: { rateLimit: { max: SESSION_ACTIONS_PER_MIN, timeWindow: '1 minute', keyGenerator: sessionKey } },
    },
    async (request, reply) => {
      const user = request.user;
      if (user === null) throw new UnauthenticatedError();
      await options.service.logoutAll(user.id);
      void reply.clearCookie(SESSION_COOKIE, baseCookieOptions(options.secureCookies));
      return reply.status(204).send();
    },
  );
};
