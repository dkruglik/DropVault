import { buildApp } from './app.js';
import { loadAppConfig } from './config/index.js';
import { installShutdown } from './shutdown.js';

async function main(): Promise<void> {
  const config = loadAppConfig();
  const app = buildApp({ trustProxy: config.trustProxy });
  installShutdown(app);
  await app.listen({ host: '0.0.0.0', port: config.port });
}

main().catch((err: unknown) => {
  // Config errors name variables only; anything else prints its type, never request data.
  const text = err instanceof Error && err.name === 'ConfigError' ? err.message : 'startup failed';
  process.stderr.write(`${text}\n`);
  process.exit(1);
});
