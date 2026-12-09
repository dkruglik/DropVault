import type { FastifyPluginAsync } from 'fastify';
import { browserStateChangeHooks } from '../../../../../presentation/http/hooks/browser-state-change.js';
import { SESSION_COOKIE, baseCookieOptions } from '../../../../../presentation/http/hooks/cookies.js';
import { requireAuth } from '../../../../../presentation/http/hooks/require-auth.js';
import { UnauthenticatedError } from '../../../../../shared/errors/index.js';
import type { LogoutService } from '../../../application/logout.service.js';
import { SESSION_ACTIONS_PER_MIN, sessionKey } from '../hooks/session-rate-limit-key.js';

export interface LogoutRouteOptions {
  readonly service: LogoutService;
  readonly secureCookies: boolean;
}

/** POST /api/auth/logout: revokes this session; 30 per minute per session (rule 41). */
export const logoutRoute: FastifyPluginAsync<LogoutRouteOptions> = async (app, options) => {
  app.post(
    '/api/auth/logout',
    {
      onRequest: [...browserStateChangeHooks],
      preHandler: [requireAuth],
      config: { rateLimit: { max: SESSION_ACTIONS_PER_MIN, timeWindow: '1 minute', keyGenerator: sessionKey } },
    },
    async (request, reply) => {
      const user = request.user;
      if (user === null) throw new UnauthenticatedError();
      await options.service.logout(user.sessionId);
      void reply.clearCookie(SESSION_COOKIE, baseCookieOptions(options.secureCookies));
      return reply.status(204).send();
    },
  );
};
