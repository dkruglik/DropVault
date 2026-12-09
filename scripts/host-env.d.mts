export const SECRET_FILES: Readonly<Record<string, string>>;
export function hostEnv(repoRoot: string, options?: { secretsDir?: string }): Record<string, string>;
