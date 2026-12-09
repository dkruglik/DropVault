import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const hostEnvUrl = pathToFileURL(path.join(repoRoot, 'scripts', 'host-env.mjs')).href;
const configUrl = pathToFileURL(path.join(repoRoot, 'backend', 'src', 'config', 'index.ts')).href;

const FILE_VARS = {
  DATABASE_PASSWORD_FILE: 'pg_password',
  WEBHOOK_SIGNING_SECRET_FILE: 'webhook_secret',
  MOCKPAY_API_KEY_FILE: 'mockpay_api_key',
  MOCKPAY_DEV_KEY_FILE: 'mockpay_dev_key',
  COOKIE_SECRET_FILE: 'cookie_secret',
  DEMO_PASSWORD_FILE: 'demo_password',
};

let fixtureDir;

beforeAll(() => {
  fixtureDir = mkdtempSync(path.join(tmpdir(), 'dv-host-env-'));
  for (const name of Object.values(FILE_VARS)) writeFileSync(path.join(fixtureDir, name), 'x'.repeat(32));
});
afterAll(() => rmSync(fixtureDir, { recursive: true, force: true }));

/** Runs hostEnv in a child process whose cwd is backend/, like the integration project. */
function hostEnvFromBackendCwd(dvPgPort, dvPgHost) {
  const script = `import { hostEnv } from ${JSON.stringify(hostEnvUrl)};
    const root = ${JSON.stringify(repoRoot)};
    process.stdout.write(JSON.stringify(hostEnv(root)));`;
  const env = { ...process.env };
  delete env.DV_PG_PORT;
  if (dvPgPort !== undefined) env.DV_PG_PORT = dvPgPort;
  delete env.DV_PG_HOST;
  if (dvPgHost !== undefined) env.DV_PG_HOST = dvPgHost;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: path.join(repoRoot, 'backend'),
    env,
    encoding: 'utf8',
  });
  return JSON.parse(out);
}

describe('hostEnv (D46)', () => {
  it('uses absolute *_FILE paths under the repo root when run from backend/', () => {
    const env = hostEnvFromBackendCwd('15432');
    for (const [variable, name] of Object.entries(FILE_VARS)) {
      expect(path.isAbsolute(env[variable]), variable).toBe(true);
      expect(env[variable]).toBe(path.join(repoRoot, '.secrets', name));
    }
  });

  it('takes the database port from DV_PG_PORT and defaults to 5432', () => {
    expect(hostEnvFromBackendCwd('15432').DATABASE_PORT).toBe('15432');
    expect(hostEnvFromBackendCwd(undefined).DATABASE_PORT).toBe('5432');
  });

  it('takes the database host from DV_PG_HOST and defaults to localhost', () => {
    expect(hostEnvFromBackendCwd('5432', 'postgres').DATABASE_HOST).toBe('postgres');
    expect(hostEnvFromBackendCwd('5432').DATABASE_HOST).toBe('localhost');
  });

  it('sets the host-mode service addresses', () => {
    expect(hostEnvFromBackendCwd('15432')).toMatchObject({
      TRUST_PROXY: 'false',
      DATABASE_HOST: 'localhost',
      MOCKPAY_INTERNAL_URL: 'http://localhost:8081',
      MAILPIT_API_URL: 'http://localhost:8025',
      API_WEBHOOK_URL: 'http://localhost:8080/internal/webhooks/mockpay',
    });
  });

  it('honours the secretsDir option', async () => {
    const { hostEnv } = await import(hostEnvUrl);
    const env = hostEnv(repoRoot, { secretsDir: fixtureDir });
    expect(env.DATABASE_PASSWORD_FILE).toBe(path.join(fixtureDir, 'pg_password'));
  });

  it('produces an env the config loaders parse (fixture secrets, no real .secrets/)', async () => {
    const { hostEnv } = await import(hostEnvUrl);
    const { loadAppConfig, loadDbConfig } = await import(configUrl);
    const env = hostEnv(repoRoot, { secretsDir: fixtureDir });
    expect(loadDbConfig(env).database.host).toBe(env.DATABASE_HOST);
    expect(loadAppConfig(env).trustProxy).toBe(false);
  });
});
