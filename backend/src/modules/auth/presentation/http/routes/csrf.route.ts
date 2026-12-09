import type { FastifyPluginAsync } from 'fastify';
import type { CsrfResponse } from '@dropvault/shared';
import { csrfSubjectOf, issueAnonymousSubject } from '../../../../../presentation/http/hooks/cookies.js';

export interface CsrfRouteOptions {
  readonly rateLimitPerMin: number;
}

/** GET /api/auth/csrf: a token bound to the session, or before login to the `dv_anon` id (D41). */
export const csrfRoute: FastifyPluginAsync<CsrfRouteOptions> = async (app, options) => {
  app.get(
    '/api/auth/csrf',
    { config: { rateLimit: { max: options.rateLimitPerMin, timeWindow: '1 minute' } } },
    (request, reply): CsrfResponse => {
      const subject = csrfSubjectOf(request) ?? issueAnonymousSubject(request, reply);
      void reply.header('Cache-Control', 'no-store');
      return { csrfToken: reply.generateCsrf({ userInfo: subject }) };
    },
  );
};
