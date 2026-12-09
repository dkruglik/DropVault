import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostEnv } from '../../../scripts/host-env.mjs';
import { migrateDeploy } from './migrate.js';
import { ensureTestDatabase, TEST_DATABASE_NAME } from './test-database.js';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const backendDir = fileURLToPath(new URL('../../', import.meta.url));

export default async function setup(): Promise<void> {
  const env = { ...hostEnv(repoRoot), DATABASE_NAME: TEST_DATABASE_NAME };
  if (existsSync(path.join(backendDir, 'prisma', 'migrations'))) await ensureTestDatabase(env);
  migrateDeploy({ backendDir, env });
}
