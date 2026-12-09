import { z } from 'zod';

/** Config failure; the message names variables only, never their values. */
export class ConfigError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Invalid mock-pay configuration: ${problems.join(', ')}`);
    this.name = 'ConfigError';
  }
}

const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8081),
});

export interface MockPayConfig {
  readonly port: number;
}

/** Fail-fast typed config; the table in plan §7 grows with the later iterations. */
export function loadMockPayConfig(env: Record<string, string | undefined> = process.env): MockPayConfig {
  const result = schema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(result.error.issues.map((i) => i.path.join('.')));
  }
  return { port: result.data.PORT };
}
