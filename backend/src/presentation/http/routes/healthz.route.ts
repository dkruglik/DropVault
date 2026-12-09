import { SHARED_VERSION } from '@dropvault/shared';
import type { FastifyPluginAsync } from 'fastify';

/** Liveness stub; later iterations add the database ping. Returning SHARED_VERSION proves `shared` resolves. */
export const healthzRoute: FastifyPluginAsync = async (app) => {
  app.get('/healthz', () => ({ status: 'ok', sharedVersion: SHARED_VERSION }));
};
