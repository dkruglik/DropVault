import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const root = (path: string): string => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  test: {
    // The proof reporter prints only when proof modules ran, so it is silent in every other run.
    reporters: ['default', root('./backend/tests/proof/support/reporter.ts')],
    projects: [
      {
        test: {
          name: 'unit',
          environment: 'node',
          include: ['backend/src/**/*.test.ts', 'mock-pay/src/**/*.test.ts', 'shared/src/**/*.test.ts'],
          exclude: ['**/integration/**', '**/node_modules/**'],
        },
      },
      {
        plugins: [react()],
        test: {
          name: 'fe',
          environment: 'jsdom',
          setupFiles: [root('./frontend/src/test/setup.ts')],
          include: ['frontend/src/**/*.test.{ts,tsx}'],
        },
      },
      {
        test: {
          name: 'scripts',
          environment: 'node',
          include: ['scripts/tests/*.test.mjs'],
          exclude: ['scripts/tests/up-urls.test.mjs', 'scripts/tests/secrets-init.test.mjs'],
        },
      },
      {
        test: {
          name: 'integration',
          environment: 'node',
          include: ['backend/src/**/integration/**/*.test.ts', 'backend/prisma/**/*.test.ts'],
          fileParallelism: false,
          setupFiles: [root('./backend/tests/setup/host-env.setup.ts')],
          globalSetup: [root('./backend/tests/setup/migrate.global-setup.ts')],
        },
      },
      {
        test: {
          name: 'stack',
          environment: 'node',
          include: ['scripts/tests/up-urls.test.mjs', 'scripts/tests/secrets-init.test.mjs'],
          fileParallelism: false,
        },
      },
      {
        test: {
          name: 'proof',
          environment: 'node',
          include: ['backend/tests/proof/**/*.proof.test.ts'],
          fileParallelism: false,
          testTimeout: 180_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
