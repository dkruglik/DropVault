import { SHARED_VERSION } from '@dropvault/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import type { DestinationStream } from 'pino';
import type { MockPayConfig } from './config.js';
import type { Ctx } from './context.js';
import { WebhookDispatcher, type Deps } from './dispatcher.js';
import { hashKeys } from './hooks/require-scope.js';
import { createLogger } from './logger.js';
import { devRoutes } from './routes/dev.js';
import { payPageRoutes } from './routes/pay-page.js';
import { refundRoutes } from './routes/refunds.js';
import { sessionRoutes } from './routes/sessions.js';
import { MockPayStore } from './store.js';

export interface BuildAppOptions {
  readonly config: MockPayConfig;
  readonly logLevel?: string;
  readonly logStream?: DestinationStream;
  /** Injectable clock, fetch and delay; tests pass fakes. */
  readonly deps?: Partial<Deps>;
}

export interface MockPayApp extends FastifyInstance {
  /** Resolves when no webhook delivery or slow payment is in flight. */
  readonly idle: () => Promise<void>;
}

const defaultDeps: Deps = {
  now: () => Date.now(),
  fetchFn: (input, init) => fetch(input, init),
  delay: (ms) => new Promise((resolve) => setTimeout(resolve, ms).unref()),
};

export function buildApp(options: BuildAppOptions): MockPayApp {
  const app = Fastify({
    loggerInstance: createLogger({
      level: options.logLevel ?? 'info',
      ...(options.logStream === undefined ? {} : { stream: options.logStream }),
    }),
  });
  const { config } = options;
  const deps: Deps = { ...defaultDeps, ...options.deps };
  const ctx: Ctx = {
    config,
    deps,
    store: new MockPayStore(),
    dispatcher: new WebhookDispatcher(config.webhookUrl, config.webhookSecret, deps, app.log),
    keys: hashKeys(config.apiKey, config.devKey),
  };

  app.setErrorHandler(async (error: { statusCode?: number }, request, reply) => {
    const status = error.statusCode !== undefined && error.statusCode < 500 ? error.statusCode : 500;
    // The err serializer keeps only type and code; never the message or stack.
    if (status === 500) request.log.error({ err: error, statusCode: status }, 'request failed');
    await reply.code(status).send({ error: { code: status === 500 ? 'INTERNAL' : 'INVALID_REQUEST' } });
  });
  app.setNotFoundHandler(async (_request, reply) => {
    await reply.code(404).send({ error: { code: 'NOT_FOUND' } });
  });

  app.get('/healthz', () => ({ status: 'ok', sharedVersion: SHARED_VERSION }));
  void app.register(sessionRoutes(ctx));
  void app.register(refundRoutes(ctx));
  void app.register(payPageRoutes(ctx));
  if (config.devControls) void app.register(devRoutes(ctx));

  return Object.assign(app, { idle: () => ctx.dispatcher.idle() });
}
