import { SHARED_VERSION } from '@dropvault/shared';
import Fastify, { type FastifyInstance } from 'fastify';
import type { DestinationStream } from 'pino';
import { createLogger } from './logger.js';

export interface BuildAppOptions {
  readonly logLevel?: string;
  readonly logStream?: DestinationStream;
}

export function buildApp(options: BuildAppOptions = {}): FastifyInstance {
  const app = Fastify({
    loggerInstance: createLogger({
      level: options.logLevel ?? 'info',
      ...(options.logStream === undefined ? {} : { stream: options.logStream }),
    }),
  });
  app.get('/healthz', () => ({ status: 'ok', sharedVersion: SHARED_VERSION }));
  return app;
}
