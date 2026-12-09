import { execFileSync, type ExecFileSyncOptions } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

type Runner = (command: string, args: string[], options: ExecFileSyncOptions) => unknown;

export interface MigrateOptions {
  readonly backendDir: string;
  readonly env: Record<string, string | undefined>;
  readonly run?: Runner;
}

/** Runs `prisma migrate deploy` once; skips while backend/prisma/migrations does not exist (it-1). */
export function migrateDeploy(options: MigrateOptions): 'skipped' | 'migrated' {
  if (!existsSync(path.join(options.backendDir, 'prisma', 'migrations'))) return 'skipped';
  const run: Runner = options.run ?? ((cmd, args, opts) => execFileSync(cmd, args, opts));
  const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
  run(npx, ['prisma', 'migrate', 'deploy'], {
    cwd: options.backendDir,
    env: { ...process.env, ...options.env },
    stdio: 'inherit',
  });
  return 'migrated';
}
