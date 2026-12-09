import { fileURLToPath } from 'node:url';
import { hostEnv } from '../../../scripts/host-env.mjs';
import { TEST_DATABASE_NAME } from './test-database.js';

// Runs inside the integration project's workers only (D46), never in globalSetup.
Object.assign(process.env, hostEnv(fileURLToPath(new URL('../../../', import.meta.url))));
process.env.DATABASE_NAME = TEST_DATABASE_NAME;
