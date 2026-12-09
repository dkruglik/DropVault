import type { FastifyPluginAsync } from 'fastify';
import type { Clock } from '../../shared/clock/index.js';
import { PasswordHasher } from '../../shared/crypto/password-hasher.js';
import type { DbTransaction, PrismaClient } from '../../shared/db/prisma-client.js';
import { LoginService } from './application/login.service.js';
import { LogoutAllService } from './application/logout-all.service.js';
import { LogoutService } from './application/logout.service.js';
import type { SessionReader } from './application/ports.js';
import { SessionPurgeJob, type PurgeResult } from './application/session-purge.job.js';
import { SessionReaderService } from './application/session-reader.service.js';
import { PrismaPlayerCredentialRepository } from './infrastructure/prisma-player-credential.repository.js';
import { PrismaSessionPurgeRepository } from './infrastructure/prisma-session-purge.repository.js';
import { PrismaSessionRepository } from './infrastructure/prisma-session.repository.js';
import { csrfRoute } from './presentation/http/routes/csrf.route.js';
import { loginRoute } from './presentation/http/routes/login.route.js';
import { logoutAllRoute } from './presentation/http/routes/logout-all.route.js';
import { logoutRoute } from './presentation/http/routes/logout.route.js';
import { meRoute } from './presentation/http/routes/me.route.js';

export interface AuthModuleOptions {
  readonly prisma: PrismaClient;
  readonly clock: Clock;
  readonly sessionTtlHours: number;
  readonly secureCookies: boolean;
  readonly csrfRateLimitPerMin: number;
}

export interface AuthModule {
  readonly sessionReader: SessionReader;
  /** Registers the five auth routes, one module each. */
  readonly routes: FastifyPluginAsync;
  /** One session-purge run on the scheduler's transaction. */
  purgeExpiredSessions(tx: DbTransaction): Promise<PurgeResult>;
}

export function createAuthModule(options: AuthModuleOptions): AuthModule {
  const sessions = new PrismaSessionRepository(options.prisma);
  const players = new PrismaPlayerCredentialRepository(options.prisma);
  const loginService = new LoginService(players, sessions, new PasswordHasher(), options.clock, options.sessionTtlHours);
  const { secureCookies } = options;
  return {
    sessionReader: new SessionReaderService(sessions, options.clock),
    routes: async (app) => {
      await app.register(csrfRoute, { rateLimitPerMin: options.csrfRateLimitPerMin });
      await app.register(loginRoute, { loginService, secureCookies });
      await app.register(logoutRoute, { service: new LogoutService(sessions), secureCookies });
      await app.register(logoutAllRoute, { service: new LogoutAllService(sessions), secureCookies });
      await app.register(meRoute);
    },
    purgeExpiredSessions: (tx) => new SessionPurgeJob(new PrismaSessionPurgeRepository(tx), options.clock).run(),
  };
}
