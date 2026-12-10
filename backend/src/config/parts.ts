import { z } from 'zod';
import { ConfigError } from './secrets.js';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');
const port = z.coerce.number().int().min(1).max(65535);
const url = z.url();
const posInt = z.coerce.number().int().min(1);
const perMinuteLimit = z.coerce.number().int().min(1).max(10000);

export const SECRET_MIN_BYTES = 32;
export const DEMO_PASSWORD_MIN_BYTES = 16;
/** The payment provider call times out after 5 s; a refund lease must outlive it (D43). */
export const PROVIDER_TIMEOUT_MS = 5000;

export const appEnvPart = { APP_ENV: z.enum(['local', 'production']).default('local') };

export const dbPart = {
  DATABASE_HOST: z.string().min(1).default('postgres'),
  DATABASE_PORT: port.default(5432),
  DATABASE_NAME: z.string().min(1).default('dropvault'),
  DATABASE_USER: z.string().min(1).default('dropvault'),
  DATABASE_PASSWORD_FILE: z.string().min(1).default('/run/dv-secrets/pg_password'),
};

export const holdPart = { HOLD_MINUTES: z.coerce.number().int().min(1).max(30).default(7) };
export const webOriginPart = { WEB_ORIGIN: url.default('http://localhost:5173') };
export const mockpayInternalPart = { MOCKPAY_INTERNAL_URL: url.default('http://mock-pay:8081') };

export const demoPart = {
  DEMO_PASSWORD_FILE: z.string().min(1).default('/run/dv-secrets/demo_password'),
};

export const seedPart = { SEED_ON_START: bool.default(true) };

export const proofPart = {
  MOCKPAY_DEV_KEY_FILE: z.string().min(1).default('/run/dv-secrets/mockpay_dev_key'),
  PROOF_BACKEND_URL: url.default('http://backend:8080'),
};

export const appPart = {
  PORT: port.default(8080),
  TRUST_PROXY: bool.default(false),
  SWEEPER_INTERVAL_MS: posInt.default(5000),
  REFUND_RETRY_INTERVAL_MS: posInt.default(5000),
  EMAIL_OUTBOX_INTERVAL_MS: posInt.default(5000),
  SESSION_PURGE_INTERVAL_MS: posInt.default(3600000),
  CSRF_RATE_LIMIT_PER_MIN: perMinuteLimit.default(300),
  OFFERS_RATE_LIMIT_PER_MIN: perMinuteLimit.default(300),
  REFUND_LEASE_MS: z.coerce.number().int().gt(PROVIDER_TIMEOUT_MS).default(30000),
  CATALOG_CACHE_TTL_MS: z.coerce.number().int().min(0).default(30000),
  GIFT_CLAIM_TTL_HOURS: posInt.default(72),
  SESSION_TTL_HOURS: posInt.default(12),
  WEBHOOK_TOLERANCE_SECONDS: posInt.default(300),
  WEBHOOK_SIGNING_SECRET_FILE: z.string().min(1).default('/run/dv-secrets/webhook_secret'),
  MOCKPAY_API_KEY_FILE: z.string().min(1).default('/run/dv-secrets/mockpay_api_key'),
  COOKIE_SECRET_FILE: z.string().min(1).default('/run/dv-secrets/cookie_secret'),
  EMAIL_PROVIDER: z.enum(['mailpit', 'memory']).default('mailpit'),
  MAILPIT_API_URL: url.default('http://mailpit:8025'),
  EMAIL_FROM: z.string().min(1).default('drops@dropvault.local'),
};

/** Parses env with a schema; problems name the variables only, never their values. */
export function parseEnv<S extends z.ZodType>(schema: S, env: Record<string, string | undefined>): z.output<S> {
  const result = schema.safeParse(env);
  if (!result.success) {
    const names = result.error.issues.map((i) => `${i.path.join('.') || 'env'}: ${i.message}`);
    throw new ConfigError(names.map((n) => n.replace(/ \(received.*$/, '')));
  }
  return result.data;
}
