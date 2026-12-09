import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import { createFixture, type Fixture } from '../../../../tests/helpers/fixtures.js';
import { buildTestApp } from '../../../../tests/helpers/test-app.js';
import { requireRole } from '../../../presentation/http/hooks/require-role.js';
import { createPrismaClient } from '../../../shared/db/prisma-client.js';
import { hashSessionToken } from '../../auth/domain/session-token.js';

const prisma = createPrismaClient();
let fx: Fixture;
let app: FastifyInstance;

beforeAll(async () => {
  fx = await createFixture(prisma, 'authz');
  await prisma.player.update({ where: { id: fx.beneficiaryId }, data: { role: 'admin' } });
  const expiresAt = new Date(Date.now() + 3_600_000);
  await prisma.session.createMany({
    data: [
      { tokenHash: hashSessionToken(`${fx.prefix}-player`), playerId: fx.buyerId, expiresAt },
      { tokenHash: hashSessionToken(`${fx.prefix}-admin`), playerId: fx.beneficiaryId, expiresAt },
      { tokenHash: hashSessionToken(`${fx.prefix}-old`), playerId: fx.beneficiaryId, expiresAt: new Date(Date.now() - 1000) },
    ],
  });
}, 60_000);
afterAll(async () => {
  await prisma.session.deleteMany({ where: { playerId: { in: [fx.buyerId, fx.beneficiaryId] } } });
  await cleanupFixture(prisma, fx);
  await prisma.$disconnect();
});
afterEach(async () => {
  await app.close();
});

function build(): FastifyInstance {
  app = buildTestApp(prisma);
  // A stub standing in for the it-8 back-office routes: the same hook they will compose.
  app.get('/api/admin/stub', { onRequest: [requireRole('admin')] }, () => ({ ok: true }));
  return app;
}

const get = (cookie?: string): Promise<{ statusCode: number; json(): unknown }> =>
  app.inject({ url: '/api/admin/stub', headers: cookie === undefined ? {} : { cookie: `dv_session=${cookie}` } });

describe('REQ-31 role protection', () => {
  it('answers 401 anonymous, 401 expired, 403 for a player and 200 for an admin', async () => {
    build();
    expect((await get()).statusCode).toBe(401);
    expect((await get(`${fx.prefix}-old`)).statusCode).toBe(401);
    expect((await get(`${fx.prefix}-nope`)).statusCode).toBe(401);
    const player = await get(`${fx.prefix}-player`);
    expect(player.statusCode).toBe(403);
    expect((player.json() as { error: { code: string } }).error.code).toBe('FORBIDDEN');
    expect((await get(`${fx.prefix}-admin`)).statusCode).toBe(200);
  });
});
