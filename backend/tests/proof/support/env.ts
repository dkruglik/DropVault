import { loadProofConfig } from '../../../src/config/index.js';
import { createPrismaClient } from '../../../src/shared/db/prisma-client.js';

/** Read once per test file from the container environment (D38: only the proof secrets are mounted). */
export const config = loadProofConfig();

export function openDb(): ReturnType<typeof createPrismaClient> {
  return createPrismaClient(config, { poolMax: 5 });
}
