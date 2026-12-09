import Fastify, { type FastifyInstance } from 'fastify';
import { SystemClock, type Clock } from '../../src/shared/clock/index.js';
import type { AuthenticatedUser, SessionReader } from '../../src/modules/auth/index.js';
import { registerAppHooks } from '../../src/presentation/http/hooks/register-app-hooks.js';
import { registerErrorHandling } from '../../src/presentation/http/errors/error-mapper.js';
import { TEST_COOKIE_SECRET, TEST_WEB_ORIGIN } from './http-session.js';

/** A SessionReader over a fixed token → user map. */
export class FakeSessionReader implements SessionReader {
  constructor(private readonly users: ReadonlyMap<string, AuthenticatedUser>) {}

  read(token: string | undefined): Promise<AuthenticatedUser | null> {
    return Promise.resolve(token === undefined ? null : (this.users.get(token) ?? null));
  }
}

export function buildHookApp(reader: SessionReader, secureCookies = false, clock: Clock = new SystemClock()): FastifyInstance {
  const app = Fastify({ logger: false });
  registerErrorHandling(app);
  registerAppHooks(app, {
    sessionReader: reader, webOrigin: TEST_WEB_ORIGIN, cookieSecret: TEST_COOKIE_SECRET, secureCookies, clock,
  });
  return app;
}

export const PLAYER_USER: AuthenticatedUser = {
  id: '00000000-0000-4000-8000-000000000001', handle: 'p', displayName: 'P', role: 'player', sessionId: 'h1',
};
