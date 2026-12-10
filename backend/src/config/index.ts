import { z } from 'zod';
import {
  appEnvPart, appPart, DEMO_PASSWORD_MIN_BYTES, dbPart, demoPart, holdPart, mockpayInternalPart,
  parseEnv, proofPart, SECRET_MIN_BYTES, seedPart, webOriginPart,
} from './parts.js';
import { ConfigError, readSecretFile } from './secrets.js';

export { ConfigError } from './secrets.js';

export type Env = Record<string, string | undefined>;

export interface DbConfig {
  readonly appEnv: 'local' | 'production';
  readonly database: {
    readonly host: string;
    readonly port: number;
    readonly name: string;
    readonly user: string;
    readonly password: string;
  };
}

type DbEnv = z.output<z.ZodObject<typeof dbPart & typeof appEnvPart>>;

function dbConfig(e: DbEnv): DbConfig {
  return {
    appEnv: e.APP_ENV,
    database: {
      host: e.DATABASE_HOST,
      port: e.DATABASE_PORT,
      name: e.DATABASE_NAME,
      user: e.DATABASE_USER,
      password: readSecretFile('DATABASE_PASSWORD_FILE', e.DATABASE_PASSWORD_FILE, SECRET_MIN_BYTES),
    },
  };
}

export function loadDbConfig(env: Env = process.env): DbConfig {
  return dbConfig(parseEnv(z.object({ ...appEnvPart, ...dbPart }), env));
}

export interface SeedConfig extends DbConfig {
  readonly demoPassword: string;
  readonly seedOnStart: boolean;
}

export function loadSeedConfig(env: Env = process.env): SeedConfig {
  const e = parseEnv(z.object({ ...appEnvPart, ...dbPart, ...demoPart, ...seedPart }), env);
  if (e.APP_ENV === 'production' && e.SEED_ON_START) {
    throw new ConfigError(['SEED_ON_START: refused when APP_ENV=production']);
  }
  return {
    ...dbConfig(e),
    demoPassword: readSecretFile('DEMO_PASSWORD_FILE', e.DEMO_PASSWORD_FILE, DEMO_PASSWORD_MIN_BYTES),
    seedOnStart: e.SEED_ON_START,
  };
}

export interface ProofConfig extends DbConfig {
  readonly demoPassword: string;
  readonly mockpayDevKey: string;
  readonly webOrigin: string;
  readonly holdMinutes: number;
  readonly proofBackendUrl: string;
  readonly mockpayInternalUrl: string;
}

export function loadProofConfig(env: Env = process.env): ProofConfig {
  const e = parseEnv(
    z.object({
      ...appEnvPart, ...dbPart, ...demoPart, ...proofPart, ...holdPart, ...webOriginPart, ...mockpayInternalPart,
    }),
    env,
  );
  return {
    ...dbConfig(e),
    demoPassword: readSecretFile('DEMO_PASSWORD_FILE', e.DEMO_PASSWORD_FILE, DEMO_PASSWORD_MIN_BYTES),
    mockpayDevKey: readSecretFile('MOCKPAY_DEV_KEY_FILE', e.MOCKPAY_DEV_KEY_FILE, SECRET_MIN_BYTES),
    webOrigin: e.WEB_ORIGIN,
    holdMinutes: e.HOLD_MINUTES,
    proofBackendUrl: e.PROOF_BACKEND_URL,
    mockpayInternalUrl: e.MOCKPAY_INTERNAL_URL,
  };
}

export interface AppConfig extends DbConfig {
  readonly port: number;
  readonly trustProxy: boolean;
  readonly webOrigin: string;
  readonly holdMinutes: number;
  readonly sweeperIntervalMs: number;
  readonly refundRetryIntervalMs: number;
  readonly emailOutboxIntervalMs: number;
  readonly sessionPurgeIntervalMs: number;
  readonly csrfRateLimitPerMin: number;
  readonly offersRateLimitPerMin: number;
  readonly refundLeaseMs: number;
  readonly catalogCacheTtlMs: number;
  readonly giftClaimTtlHours: number;
  readonly sessionTtlHours: number;
  readonly webhookToleranceSeconds: number;
  readonly webhookSigningSecret: string;
  readonly mockpayApiKey: string;
  readonly cookieSecret: string;
  readonly mockpayInternalUrl: string;
  readonly emailProvider: 'mailpit' | 'memory';
  readonly mailpitApiUrl: string;
  readonly emailFrom: string;
}

const appSchema = z.object({
  ...appEnvPart, ...dbPart, ...holdPart, ...webOriginPart, ...mockpayInternalPart, ...appPart,
});

export function loadAppConfig(env: Env = process.env): AppConfig {
  const e = parseEnv(appSchema, env);
  if (e.APP_ENV === 'production') {
    throw new ConfigError(['APP_ENV=production is not supported: no production email provider exists (plan §2.2)']);
  }
  const secret = (name: string, path: string): string => readSecretFile(name, path, SECRET_MIN_BYTES);
  return {
    ...dbConfig(e),
    port: e.PORT,
    trustProxy: e.TRUST_PROXY,
    webOrigin: e.WEB_ORIGIN,
    holdMinutes: e.HOLD_MINUTES,
    sweeperIntervalMs: e.SWEEPER_INTERVAL_MS,
    refundRetryIntervalMs: e.REFUND_RETRY_INTERVAL_MS,
    emailOutboxIntervalMs: e.EMAIL_OUTBOX_INTERVAL_MS,
    sessionPurgeIntervalMs: e.SESSION_PURGE_INTERVAL_MS,
    csrfRateLimitPerMin: e.CSRF_RATE_LIMIT_PER_MIN,
    offersRateLimitPerMin: e.OFFERS_RATE_LIMIT_PER_MIN,
    refundLeaseMs: e.REFUND_LEASE_MS,
    catalogCacheTtlMs: e.CATALOG_CACHE_TTL_MS,
    giftClaimTtlHours: e.GIFT_CLAIM_TTL_HOURS,
    sessionTtlHours: e.SESSION_TTL_HOURS,
    webhookToleranceSeconds: e.WEBHOOK_TOLERANCE_SECONDS,
    webhookSigningSecret: secret('WEBHOOK_SIGNING_SECRET_FILE', e.WEBHOOK_SIGNING_SECRET_FILE),
    mockpayApiKey: secret('MOCKPAY_API_KEY_FILE', e.MOCKPAY_API_KEY_FILE),
    cookieSecret: secret('COOKIE_SECRET_FILE', e.COOKIE_SECRET_FILE),
    mockpayInternalUrl: e.MOCKPAY_INTERNAL_URL,
    emailProvider: e.EMAIL_PROVIDER,
    mailpitApiUrl: e.MAILPIT_API_URL,
    emailFrom: e.EMAIL_FROM,
  };
}
