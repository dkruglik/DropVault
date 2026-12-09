import { z } from 'zod';
import { ConfigError } from './config-error.js';
import { readSecretFile, type SecretReader } from './secrets.js';

export { ConfigError };

const SECRET_MIN_BYTES = 32;
const origin = (fallback: string) =>
  z.url().refine((v) => URL.canParse(v) && new URL(v).origin === v, 'must be an origin without a path').default(fallback);

export const mockPayEnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8081),
  WEB_ORIGIN: origin('http://localhost:5173'),
  MOCKPAY_PUBLIC_URL: origin('http://localhost:8081'),
  API_WEBHOOK_URL: z.url({ protocol: /^https?$/ }),
  SLOW_DELAY_MS: z.coerce.number().int().min(0).max(3_600_000).default(30_000),
  DEV_CONTROLS: z.enum(['true', 'false']).default('true'),
  WEBHOOK_SIGNING_SECRET_FILE: z.string().min(1),
  MOCKPAY_API_KEY_FILE: z.string().min(1),
  MOCKPAY_DEV_KEY_FILE: z.string().min(1).optional(),
});

export interface MockPayConfig {
  readonly port: number;
  readonly webOrigin: string;
  readonly publicUrl: string;
  readonly webhookUrl: string;
  readonly slowDelayMs: number;
  readonly devControls: boolean;
  readonly webhookSecret: string;
  readonly apiKey: string;
  /** Present only when dev controls are on. */
  readonly devKey: string | undefined;
}

/** Fail-fast typed config (plan §7). Secrets come from `*_FILE` paths. */
export function loadMockPayConfig(
  env: Record<string, string | undefined> = process.env,
  readSecret: SecretReader = readSecretFile,
): MockPayConfig {
  const result = mockPayEnvSchema.safeParse(env);
  const problems = result.success ? [] : result.error.issues.map((i) => i.path.join('.'));
  if (result.success && result.data.DEV_CONTROLS === 'true' && result.data.MOCKPAY_DEV_KEY_FILE === undefined) {
    problems.push('MOCKPAY_DEV_KEY_FILE');
  }
  if (!result.success || problems.length > 0) throw new ConfigError(problems);
  const d = result.data;
  const devControls = d.DEV_CONTROLS === 'true';
  return {
    port: d.PORT,
    webOrigin: d.WEB_ORIGIN,
    publicUrl: d.MOCKPAY_PUBLIC_URL,
    webhookUrl: d.API_WEBHOOK_URL,
    slowDelayMs: d.SLOW_DELAY_MS,
    devControls,
    webhookSecret: readSecret('WEBHOOK_SIGNING_SECRET_FILE', d.WEBHOOK_SIGNING_SECRET_FILE, SECRET_MIN_BYTES),
    apiKey: readSecret('MOCKPAY_API_KEY_FILE', d.MOCKPAY_API_KEY_FILE, SECRET_MIN_BYTES),
    devKey: devControls && d.MOCKPAY_DEV_KEY_FILE !== undefined
      ? readSecret('MOCKPAY_DEV_KEY_FILE', d.MOCKPAY_DEV_KEY_FILE, SECRET_MIN_BYTES)
      : undefined,
  };
}
