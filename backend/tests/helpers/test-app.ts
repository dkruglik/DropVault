import type { FastifyInstance } from 'fastify';
import type { DestinationStream } from 'pino';
import { buildApp, type PaymentsDeps, type PurchasesDeps, type SecurityConfig } from '../../src/app.js';
import { SystemClock, type Clock } from '../../src/shared/clock/index.js';
import type { PrismaClient } from '../../src/shared/db/prisma-client.js';
import { TEST_COOKIE_SECRET, TEST_WEB_ORIGIN } from './http-session.js';

export const TEST_HOLD_MINUTES = 7;

export const TEST_SECURITY: SecurityConfig = {
  webOrigin: TEST_WEB_ORIGIN,
  cookieSecret: TEST_COOKIE_SECRET,
  secureCookies: false,
  sessionTtlHours: 12,
  csrfRateLimitPerMin: 300,
  offersRateLimitPerMin: 300,
};

/** The real app over the test database; each call has fresh rate-limit counters. */
export function buildTestApp(
  prisma: PrismaClient,
  options: {
    security?: Partial<SecurityConfig>;
    clock?: Clock;
    holdMinutes?: number;
    /** As in compose behind Caddy: `request.ip` comes from X-Forwarded-For. */
    trustProxy?: boolean;
    /** Mounts the payments module with these dependencies. */
    payments?: PaymentsDeps;
    /** Creates the scheduler (not started) so tests can `tick` and `kick` jobs. */
    jobs?: boolean;
    /** Mounts the purchases module (routes and, with `jobs`, the gift email outbox). */
    purchases?: PurchasesDeps;
    /** A captured log stream, to prove what is (not) logged. */
    logStream?: DestinationStream;
    logLevel?: string;
  } = {},
): FastifyInstance {
  return buildApp({
    logLevel: options.logLevel ?? 'silent',
    ...(options.logStream === undefined ? {} : { logStream: options.logStream }),
    ...(options.trustProxy === undefined ? {} : { trustProxy: options.trustProxy }),
    deps: {
      prisma,
      clock: options.clock ?? new SystemClock(),
      holdMinutes: options.holdMinutes ?? TEST_HOLD_MINUTES,
      security: { ...TEST_SECURITY, ...options.security },
      ...(options.payments === undefined ? {} : { payments: options.payments }),
      ...(options.purchases === undefined ? {} : { purchases: options.purchases }),
      ...(options.jobs === true
        ? {
            jobs: {
              sessionPurgeIntervalMs: 3_600_000, sweeperIntervalMs: 5000, refundRetryIntervalMs: 5000, emailOutboxIntervalMs: 5000,
            },
          }
        : {}),
    },
  });
}
