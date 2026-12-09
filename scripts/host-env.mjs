import path from 'node:path';

/** Config variable -> secret file name written by secrets-init (D38). */
export const SECRET_FILES = {
  DATABASE_PASSWORD_FILE: 'pg_password',
  WEBHOOK_SIGNING_SECRET_FILE: 'webhook_secret',
  MOCKPAY_API_KEY_FILE: 'mockpay_api_key',
  MOCKPAY_DEV_KEY_FILE: 'mockpay_dev_key',
  COOKIE_SECRET_FILE: 'cookie_secret',
  DEMO_PASSWORD_FILE: 'demo_password',
};

/**
 * Host mode (dev mode and CI integration, D46): the overrides a process on the host needs
 * to reach the compose services and read the master secrets. No env file, no cwd dependence.
 *
 * @param {string} repoRoot absolute repository root; callers derive it from their own file location
 * @param {{ secretsDir?: string }} [options] defaults to `<repoRoot>/.secrets`
 * @returns {Record<string, string>}
 */
export function hostEnv(repoRoot, options = {}) {
  const root = path.resolve(repoRoot);
  const secretsDir = path.resolve(options.secretsDir ?? path.join(root, '.secrets'));
  const files = Object.fromEntries(
    Object.entries(SECRET_FILES).map(([variable, name]) => [variable, path.join(secretsDir, name)]),
  );
  return {
    TRUST_PROXY: 'false',
    DATABASE_HOST: process.env.DV_PG_HOST ?? 'localhost',
    DATABASE_PORT: process.env.DV_PG_PORT ?? '5432',
    MOCKPAY_INTERNAL_URL: 'http://localhost:8081',
    MAILPIT_API_URL: 'http://localhost:8025',
    API_WEBHOOK_URL: 'http://localhost:8080/internal/webhooks/mockpay',
    ...files,
  };
}
