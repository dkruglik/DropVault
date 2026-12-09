import type { Clock } from '../../../shared/clock/index.js';
import type { AuthenticatedUser, SessionReader } from '../../../modules/auth/index.js';

export interface AppSecurity {
  readonly sessionReader: SessionReader;
  /** The single allowed browser Origin (`new URL(WEB_ORIGIN).origin`). */
  readonly webOrigin: string;
  readonly secureCookies: boolean;
  readonly clock: Clock;
}

declare module 'fastify' {
  interface FastifyInstance {
    security: AppSecurity;
  }
  interface FastifyRequest {
    /** The authenticated player; null for an anonymous request. */
    user: AuthenticatedUser | null;
  }
}
