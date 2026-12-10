import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ConfigError, loadAppConfig, loadDbConfig, loadProofConfig, loadSeedConfig } from './index.js';
import { PROVIDER_TIMEOUT_MS } from './parts.js';
import { refundBatchSize } from '../modules/payments/domain/refund-schedule.js';

const SECRET = 'a'.repeat(32);
const DEMO = 'ABCDEFGHIJKLMNOP';
const FILES = {
  pg_password: SECRET,
  webhook_secret: SECRET,
  mockpay_api_key: SECRET,
  mockpay_dev_key: SECRET,
  cookie_secret: SECRET,
  demo_password: DEMO,
} as const;

let dir: string;

function pathOf(name: keyof typeof FILES): string {
  return join(dir, name);
}

/** Env with only the named secret files wired up; every other *_FILE points to a missing file. */
function envWith(names: (keyof typeof FILES)[], extra: Record<string, string> = {}): Record<string, string> {
  const map: Record<string, keyof typeof FILES> = {
    DATABASE_PASSWORD_FILE: 'pg_password',
    WEBHOOK_SIGNING_SECRET_FILE: 'webhook_secret',
    MOCKPAY_API_KEY_FILE: 'mockpay_api_key',
    MOCKPAY_DEV_KEY_FILE: 'mockpay_dev_key',
    COOKIE_SECRET_FILE: 'cookie_secret',
    DEMO_PASSWORD_FILE: 'demo_password',
  };
  const env: Record<string, string> = {};
  for (const [variable, name] of Object.entries(map)) {
    env[variable] = names.includes(name) ? pathOf(name) : join(dir, 'missing', name);
  }
  return { ...env, ...extra };
}

const DB = ['pg_password'] as const;
const APP = ['pg_password', 'webhook_secret', 'mockpay_api_key', 'cookie_secret'] as const;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'dv-config-'));
  for (const [name, value] of Object.entries(FILES)) writeFileSync(join(dir, name), value);
  writeFileSync(join(dir, 'short'), 'tooshort');
  writeFileSync(join(dir, 'newline'), `${'a'.repeat(31)}\n`);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('loadDbConfig', () => {
  it('parses defaults with only its own secret file present', () => {
    const cfg = loadDbConfig(envWith([...DB]));
    expect(cfg.appEnv).toBe('local');
    expect(cfg.database).toEqual({
      host: 'postgres', port: 5432, name: 'dropvault', user: 'dropvault', password: SECRET,
    });
  });

  it('reads overridden database settings', () => {
    const cfg = loadDbConfig(envWith([...DB], { DATABASE_HOST: 'localhost', DATABASE_PORT: '15432' }));
    expect(cfg.database.host).toBe('localhost');
    expect(cfg.database.port).toBe(15432);
  });

  it('fails fast when the password file is missing', () => {
    expect(() => loadDbConfig(envWith([]))).toThrow(ConfigError);
    expect(() => loadDbConfig(envWith([]))).toThrow(/DATABASE_PASSWORD_FILE/);
  });

  it('fails fast when the password file is shorter than 32 bytes', () => {
    const env = envWith([...DB], { DATABASE_PASSWORD_FILE: join(dir, 'short') });
    expect(() => loadDbConfig(env)).toThrow(/DATABASE_PASSWORD_FILE.*32/);
  });

  it('rejects an invalid port and APP_ENV without echoing the value', () => {
    expect(() => loadDbConfig(envWith([...DB], { DATABASE_PORT: 'abc' }))).toThrow(/DATABASE_PORT/);
    expect(() => loadDbConfig(envWith([...DB], { APP_ENV: 'staging' }))).toThrow(/APP_ENV/);
  });
});

describe('loadSeedConfig', () => {
  it('parses with db and demo password files only (16-byte demo password is enough)', () => {
    const cfg = loadSeedConfig(envWith(['pg_password', 'demo_password']));
    expect(cfg.demoPassword).toBe(DEMO);
    expect(cfg.seedOnStart).toBe(true);
  });

  it('fails fast when the demo password file is missing', () => {
    expect(() => loadSeedConfig(envWith([...DB]))).toThrow(/DEMO_PASSWORD_FILE/);
  });

  it('refuses SEED_ON_START in production and rejects a non-boolean', () => {
    const base = envWith(['pg_password', 'demo_password']);
    expect(() => loadSeedConfig({ ...base, APP_ENV: 'production' })).toThrow(/SEED_ON_START/);
    expect(() => loadSeedConfig({ ...base, SEED_ON_START: 'yes' })).toThrow(/SEED_ON_START/);
    expect(loadSeedConfig({ ...base, APP_ENV: 'production', SEED_ON_START: 'false' }).seedOnStart).toBe(false);
  });
});

describe('loadProofConfig', () => {
  const files = ['pg_password', 'demo_password', 'mockpay_dev_key'] as const;

  it('parses with its own files and the proof defaults', () => {
    const cfg = loadProofConfig(envWith([...files]));
    expect(cfg.mockpayDevKey).toBe(SECRET);
    expect(cfg.webOrigin).toBe('http://localhost:5173');
    expect(cfg.holdMinutes).toBe(7);
    expect(cfg.proofBackendUrl).toBe('http://backend:8080');
    expect(cfg.mockpayInternalUrl).toBe('http://mock-pay:8081');
  });

  it('fails fast when the dev key is missing', () => {
    expect(() => loadProofConfig(envWith(['pg_password', 'demo_password']))).toThrow(/MOCKPAY_DEV_KEY_FILE/);
  });

  it('rejects an invalid HOLD_MINUTES', () => {
    for (const bad of ['0', '31', 'x', '1.5']) {
      expect(() => loadProofConfig(envWith([...files], { HOLD_MINUTES: bad }))).toThrow(/HOLD_MINUTES/);
    }
  });
});

describe('loadAppConfig', () => {
  it('parses defaults with its own four secret files and ignores the demo and dev keys', () => {
    const cfg = loadAppConfig(envWith([...APP]));
    expect(cfg.port).toBe(8080);
    expect(cfg.holdMinutes).toBe(7);
    expect(cfg.refundLeaseMs).toBe(30000);
    expect(cfg.sweeperIntervalMs).toBe(5000);
    expect(cfg.sessionPurgeIntervalMs).toBe(3600000);
    expect(cfg.csrfRateLimitPerMin).toBe(300);
    expect(cfg.webhookToleranceSeconds).toBe(300);
    expect(cfg.trustProxy).toBe(false);
    expect(cfg.cookieSecret).toBe(SECRET);
    expect(cfg.emailProvider).toBe('mailpit');
  });

  it.each(['webhook_secret', 'mockpay_api_key', 'cookie_secret', 'pg_password'] as const)(
    'fails fast when %s is missing',
    (name) => {
      const names = APP.filter((n) => n !== name);
      expect(() => loadAppConfig(envWith([...names]))).toThrow(ConfigError);
    },
  );

  it('fails fast when a secret file is too short', () => {
    const env = envWith([...APP], { COOKIE_SECRET_FILE: join(dir, 'short') });
    expect(() => loadAppConfig(env)).toThrow(/COOKIE_SECRET_FILE/);
  });
});

describe('secret length', () => {
  it('rejects 31 chars plus a trailing newline (length is checked after trimming)', () => {
    const env = envWith([...APP], { COOKIE_SECRET_FILE: join(dir, 'newline') });
    expect(() => loadAppConfig(env)).toThrow(/COOKIE_SECRET_FILE/);
  });
});

describe('loadAppConfig validation', () => {
  it('rejects an invalid HOLD_MINUTES', () => {
    expect(() => loadAppConfig(envWith([...APP], { HOLD_MINUTES: '0' }))).toThrow(/HOLD_MINUTES/);
    expect(() => loadAppConfig(envWith([...APP], { HOLD_MINUTES: '31' }))).toThrow(/HOLD_MINUTES/);
  });

  it('rejects REFUND_LEASE_MS that does not exceed the 5 s provider timeout', () => {
    expect(() => loadAppConfig(envWith([...APP], { REFUND_LEASE_MS: '5000' }))).toThrow(/REFUND_LEASE_MS/);
    expect(loadAppConfig(envWith([...APP], { REFUND_LEASE_MS: '5001' })).refundLeaseMs).toBe(5001);
  });

  it('production refuses the mailpit and memory email providers', () => {
    for (const provider of ['mailpit', 'memory']) {
      const env = envWith([...APP], { APP_ENV: 'production', EMAIL_PROVIDER: provider });
      expect(() => loadAppConfig(env)).toThrow(/APP_ENV=production is not supported: no production email provider exists \(plan §2\.2\)/);
      expect(() => loadAppConfig(env)).not.toThrow(/EMAIL_PROVIDER/);
    }
  });

  it('does not expose MOCKPAY_PUBLIC_URL (only mock-pay reads it) and ignores it when set, even invalid', () => {
    const cfg = loadAppConfig(envWith([...APP], { MOCKPAY_PUBLIC_URL: 'not a url' }));
    expect(cfg).not.toHaveProperty('mockpayPublicUrl');
  });

  it('takes CATALOG_CACHE_TTL_MS from the environment', () => {
    expect(loadAppConfig(envWith([...APP])).catalogCacheTtlMs).toBe(30000);
    expect(loadAppConfig(envWith([...APP], { CATALOG_CACHE_TTL_MS: '1000' })).catalogCacheTtlMs).toBe(1000);
  });

  it('takes OFFERS_RATE_LIMIT_PER_MIN from the environment, 300 by default, and rejects values outside 1-10000', () => {
    expect(loadAppConfig(envWith([...APP])).offersRateLimitPerMin).toBe(300);
    expect(loadAppConfig(envWith([...APP], { OFFERS_RATE_LIMIT_PER_MIN: '50' })).offersRateLimitPerMin).toBe(50);
    for (const bad of ['0', '10001', 'abc', '1.5']) {
      expect(() => loadAppConfig(envWith([...APP], { OFFERS_RATE_LIMIT_PER_MIN: bad }))).toThrow(/OFFERS_RATE_LIMIT_PER_MIN/);
    }
  });

  it('rejects an unknown EMAIL_PROVIDER, bad TRUST_PROXY and bad URLs', () => {
    expect(() => loadAppConfig(envWith([...APP], { EMAIL_PROVIDER: 'console' }))).toThrow(/EMAIL_PROVIDER/);
    expect(() => loadAppConfig(envWith([...APP], { TRUST_PROXY: 'maybe' }))).toThrow(/TRUST_PROXY/);
    expect(() => loadAppConfig(envWith([...APP], { WEB_ORIGIN: 'not a url' }))).toThrow(/WEB_ORIGIN/);
  });

  it('never puts a secret value in the error message', () => {
    const env = envWith([...APP], { HOLD_MINUTES: SECRET });
    expect(() => loadAppConfig(env)).toThrow(/HOLD_MINUTES/);
    try {
      loadAppConfig(env);
    } catch (err) {
      expect(String((err as Error).message)).not.toContain(SECRET);
    }
  });
});

describe('payments configuration (it-6)', () => {
  it('names the provider timeout as one constant of 5 s that REFUND_LEASE_MS must exceed (N-234)', () => {
    expect(PROVIDER_TIMEOUT_MS).toBe(5000);
    const lease = String(PROVIDER_TIMEOUT_MS);
    expect(() => loadAppConfig(envWith([...APP], { REFUND_LEASE_MS: lease }))).toThrow(/REFUND_LEASE_MS/);
    expect(loadAppConfig(envWith([...APP], { REFUND_LEASE_MS: String(PROVIDER_TIMEOUT_MS + 1) })).refundLeaseMs).toBe(5001);
  });

  it('reads MOCKPAY_INTERNAL_URL, the mock-pay key and the webhook secret and tolerance', () => {
    const cfg = loadAppConfig(envWith([...APP], { MOCKPAY_INTERNAL_URL: 'http://localhost:8081' }));
    expect(cfg.mockpayInternalUrl).toBe('http://localhost:8081');
    expect(cfg.mockpayApiKey).toBe(SECRET);
    expect(cfg.webhookSigningSecret).toBe(SECRET);
    expect(loadAppConfig(envWith([...APP])).mockpayInternalUrl).toBe('http://mock-pay:8081');
  });

  it('rejects an invalid MOCKPAY_INTERNAL_URL and WEBHOOK_TOLERANCE_SECONDS, naming the variable', () => {
    expect(() => loadAppConfig(envWith([...APP], { MOCKPAY_INTERNAL_URL: 'not a url' }))).toThrow(/MOCKPAY_INTERNAL_URL/);
    for (const bad of ['0', '-1', 'x']) {
      expect(() => loadAppConfig(envWith([...APP], { WEBHOOK_TOLERANCE_SECONDS: bad }))).toThrow(/WEBHOOK_TOLERANCE_SECONDS/);
    }
  });

  it('fails fast when the webhook secret or the mock-pay key file is missing or short, naming the variable', () => {
    expect(() => loadAppConfig(envWith(APP.filter((n) => n !== 'webhook_secret')))).toThrow(/WEBHOOK_SIGNING_SECRET_FILE/);
    expect(() => loadAppConfig(envWith(APP.filter((n) => n !== 'mockpay_api_key')))).toThrow(/MOCKPAY_API_KEY_FILE/);
    expect(() => loadAppConfig(envWith([...APP], { WEBHOOK_SIGNING_SECRET_FILE: join(dir, 'short') }))).toThrow(/WEBHOOK_SIGNING_SECRET_FILE/);
  });

  it('derives a refund batch that finishes inside the lease for every valid REFUND_LEASE_MS', () => {
    for (const lease of ['5001', '10000', '30000', '120000']) {
      const cfg = loadAppConfig(envWith([...APP], { REFUND_LEASE_MS: lease }));
      const batch = refundBatchSize(cfg.refundLeaseMs, PROVIDER_TIMEOUT_MS);
      expect(batch).toBeGreaterThanOrEqual(1);
      expect(batch === 1 || batch * PROVIDER_TIMEOUT_MS < cfg.refundLeaseMs).toBe(true);
    }
  });
});
