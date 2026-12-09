import { buildApp } from './app.js';
import { ConfigError, loadMockPayConfig } from './config.js';
import { installShutdown } from './shutdown.js';

async function main(): Promise<void> {
  const config = loadMockPayConfig();
  const app = buildApp({ config });
  installShutdown(app);
  await app.listen({ host: '0.0.0.0', port: config.port });
}

main().catch((err: unknown) => {
  // Config errors name variables only; anything else prints a constant, never request data.
  process.stderr.write(`${err instanceof ConfigError ? err.message : 'startup failed'}\n`);
  process.exit(1);
});
