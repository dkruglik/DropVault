import type { FastifyInstance } from 'fastify';
import type { EmailProvider } from './infrastructure/email/index.js';
import { Scheduler } from './jobs/scheduler.js';
import { createAuthModule, type AuthModule } from './modules/auth/index.js';
import type { PaymentProviderPort } from './modules/payments/index.js';
import { registerAppHooks } from './presentation/http/hooks/register-app-hooks.js';
import type { Clock } from './shared/clock/index.js';
import type { PrismaClient } from './shared/db/prisma-client.js';

export interface SecurityConfig {
  readonly webOrigin: string;
  readonly cookieSecret: string;
  readonly secureCookies: boolean;
  readonly sessionTtlHours: number;
  readonly csrfRateLimitPerMin: number;
  readonly offersRateLimitPerMin: number;
}

export interface AppDeps {
  readonly prisma: PrismaClient;
  readonly clock: Clock;
  readonly security: SecurityConfig;
  /** HOLD_MINUTES: how long a reservation holds its units (D4). */
  readonly holdMinutes: number;
  /** CATALOG_CACHE_TTL_MS: catalog metadata cache TTL; omitted means the 30 s default (D7). */
  readonly catalogCacheTtlMs?: number;
  /** Present in the server process only; tests tick jobs themselves. */
  readonly jobs?: {
    readonly sessionPurgeIntervalMs: number;
    readonly sweeperIntervalMs: number;
    readonly refundRetryIntervalMs: number;
    /** The gift email outbox (F7); omitted by tests that tick nothing. */
    readonly emailOutboxIntervalMs?: number;
  };
  /** Payments wiring (webhook secret, provider, refund lease); tests without payments omit it. */
  readonly payments?: PaymentsDeps;
  /** Purchases wiring (email provider, gift link TTL); tests without purchases omit it. */
  readonly purchases?: PurchasesDeps;
}

export interface PurchasesDeps {
  readonly email: EmailProvider;
  readonly giftClaimTtlHours: number;
}

export interface PaymentsDeps {
  readonly provider: PaymentProviderPort;
  readonly webhookSigningSecret: string;
  readonly webhookToleranceSeconds: number;
  readonly refundLeaseMs: number;
}

declare module 'fastify' {
  interface FastifyInstance {
    /** Set when `deps.jobs` is given; the server starts it after listen. */
    scheduler?: Scheduler;
  }
}

export const SESSION_PURGE_LOCK_KEY = 470_100;

/** Builds the auth module, wires the app-wide hooks around its session reader, and mounts its routes. */
export function registerAuthModule(app: FastifyInstance, deps: AppDeps): AuthModule {
  const { security } = deps;
  const auth = createAuthModule({
    prisma: deps.prisma,
    clock: deps.clock,
    sessionTtlHours: security.sessionTtlHours,
    secureCookies: security.secureCookies,
    csrfRateLimitPerMin: security.csrfRateLimitPerMin,
  });
  registerAppHooks(app, {
    sessionReader: auth.sessionReader,
    webOrigin: security.webOrigin,
    cookieSecret: security.cookieSecret,
    secureCookies: security.secureCookies,
    clock: deps.clock,
  });
  void app.register(auth.routes);
  if (deps.jobs === undefined) return auth;
  const scheduler = new Scheduler(deps.prisma, app.log);
  app.decorate('scheduler', scheduler);
  app.addHook('onClose', () => scheduler.stop());
  scheduler.register({
    name: 'session-purge',
    lockKey: SESSION_PURGE_LOCK_KEY,
    intervalMs: deps.jobs.sessionPurgeIntervalMs,
    run: async (tx) => {
      const { deleted, batches } = await auth.purgeExpiredSessions(tx);
      if (deleted > 0) app.log.info({ deleted, batches }, 'expired sessions purged');
    },
  });
  return auth;
}
