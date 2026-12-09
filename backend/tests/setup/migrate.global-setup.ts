import { fileURLToPath } from 'node:url';
import { hostEnv } from '../../../scripts/host-env.mjs';
import { migrateDeploy } from './migrate.js';

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));

export default function setup(): void {
  migrateDeploy({ backendDir: fileURLToPath(new URL('../../', import.meta.url)), env: hostEnv(repoRoot) });
}
