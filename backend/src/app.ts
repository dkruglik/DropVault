import Fastify, { type FastifyInstance } from 'fastify';
import type { DestinationStream } from 'pino';
import { frameworkErrors, registerErrorHandling } from './presentation/http/errors/error-mapper.js';
import { createLogger } from './presentation/http/errors/logger.js';
import { healthzRoute } from './presentation/http/routes/healthz.route.js';

export interface BuildAppOptions {
  readonly logLevel?: string;
  readonly logStream?: DestinationStream;
  readonly trustProxy?: boolean;
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({
    loggerInstance: createLogger({
      level: options.logLevel ?? 'info',
      ...(options.logStream === undefined ? {} : { stream: options.logStream }),
    }),
    trustProxy: options.trustProxy ?? false,
    frameworkErrors,
  });
  registerErrorHandling(app);
  void app.register(healthzRoute);
  return app;
}
