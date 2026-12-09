import { fileURLToPath } from 'node:url';
import { hostEnv } from '../../../scripts/host-env.mjs';

// Runs inside the integration project's workers only (D46), never in globalSetup.
Object.assign(process.env, hostEnv(fileURLToPath(new URL('../../../', import.meta.url))));
