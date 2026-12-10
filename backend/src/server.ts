import { buildApp } from './app.js';
import { loadAppConfig } from './config/index.js';
import { EmailProviderFactory } from './infrastructure/email/index.js';
import { MockPayAdapter } from './modules/payments/index.js';
import { installShutdown } from './shutdown.js';
import { SystemClock } from './shared/clock/index.js';
import { createPrismaClient } from './shared/db/prisma-client.js';

async function main(): Promise<void> {
  const config = loadAppConfig();
  const prisma = createPrismaClient(config);
  const app = buildApp({
    trustProxy: config.trustProxy,
    deps: {
      prisma,
      clock: new SystemClock(),
      holdMinutes: config.holdMinutes,
      catalogCacheTtlMs: config.catalogCacheTtlMs,
      jobs: {
        sessionPurgeIntervalMs: config.sessionPurgeIntervalMs,
        sweeperIntervalMs: config.sweeperIntervalMs,
        refundRetryIntervalMs: config.refundRetryIntervalMs,
        emailOutboxIntervalMs: config.emailOutboxIntervalMs,
      },
      purchases: { email: EmailProviderFactory.create(config), giftClaimTtlHours: config.giftClaimTtlHours },
      payments: {
        provider: new MockPayAdapter({ baseUrl: config.mockpayInternalUrl, apiKey: config.mockpayApiKey }),
        webhookSigningSecret: config.webhookSigningSecret,
        webhookToleranceSeconds: config.webhookToleranceSeconds,
        refundLeaseMs: config.refundLeaseMs,
      },
      security: {
        webOrigin: config.webOrigin,
        cookieSecret: config.cookieSecret,
        secureCookies: config.appEnv === 'production',
        sessionTtlHours: config.sessionTtlHours,
        csrfRateLimitPerMin: config.csrfRateLimitPerMin,
        offersRateLimitPerMin: config.offersRateLimitPerMin,
      },
    },
  });
  app.addHook('onClose', async () => {
    await prisma.$disconnect();
  });
  installShutdown(app);
  await app.listen({ host: '0.0.0.0', port: config.port });
  app.scheduler?.start();
}

main().catch((err: unknown) => {
  // Config errors name variables only; anything else prints its type, never request data.
  const text = err instanceof Error && err.name === 'ConfigError' ? err.message : 'startup failed';
  process.stderr.write(`${text}\n`);
  process.exit(1);
});
