import type { FastifyPluginAsync } from 'fastify';
import type { GamesResponse } from '@dropvault/shared';
import type { ListGamesService } from '../../../application/list-games.service.js';

/** GET /api/games: the static game list for the filter. */
export const gamesRoute: FastifyPluginAsync<{ service: ListGamesService }> = async (app, { service }) => {
  app.get('/api/games', async (_request, reply): Promise<GamesResponse> => {
    void reply.header('Cache-Control', 'no-store');
    return { games: await service.list() };
  });
};
