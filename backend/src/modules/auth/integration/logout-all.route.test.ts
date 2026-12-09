import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import { createFixture, type Fixture } from '../../../../tests/helpers/fixtures.js';
import { CookieJar, fetchCsrf, loginAs, postJson, TEST_WEB_ORIGIN } from '../../../../tests/helpers/http-session.js';
import { buildTestApp } from '../../../../tests/helpers/test-app.js';
import { PasswordHasher } from '../../../shared/crypto/password-hasher.js';
import { createPrismaClient } from '../../../shared/db/prisma-client.js';
import { hashSessionToken } from '../domain/session-token.js';

const prisma = createPrismaClient();
const PASSWORD = 'correct horse battery';
let fx: Fixture;
let handle: string;
let app: FastifyInstance;

beforeAll(async () => {
  fx = await createFixture(prisma, 'logout');
  handle = `${fx.prefix}-buyer`;
  await prisma.player.update({ where: { id: fx.buyerId }, data: { passwordHash: await new PasswordHasher().hash(PASSWORD) } });
}, 60_000);
afterAll(async () => {
  await prisma.session.deleteMany({ where: { playerId: { in: [fx.buyerId, fx.beneficiaryId] } } });
  await cleanupFixture(prisma, fx);
  await prisma.$disconnect();
});
afterEach(async () => {
  await app.close();
});

async function loggedIn(): Promise<CookieJar> {
  const jar = new CookieJar();
  expect((await loginAs(app, jar, handle, PASSWORD)).statusCode).toBe(200);
  return jar;
}

const sessionCount = (): Promise<number> => prisma.session.count({ where: { playerId: fx.buyerId } });
const meStatus = async (jar: CookieJar): Promise<number> =>
  (await app.inject({ url: '/api/auth/me', headers: { cookie: jar.header() } })).statusCode;

describe('POST /api/auth/logout', () => {
  it('revokes only this session at once and clears the cookie', async () => {
    app = buildTestApp(prisma);
    const a = await loggedIn();
    const b = await loggedIn();
    const res = await postJson(app, a, '/api/auth/logout', {}, { token: await fetchCsrf(app, a) });
    expect(res.statusCode).toBe(204);
    expect(a.get('dv_session')).toBeUndefined();
    expect(await meStatus(b)).toBe(200);
    expect(await sessionCount()).toBe(1);
  });

  it('needs a session (401) and a CSRF token (403)', async () => {
    app = buildTestApp(prisma);
    const anon = new CookieJar();
    const anonRes = await postJson(app, anon, '/api/auth/logout', {}, { token: await fetchCsrf(app, anon) });
    expect(anonRes.statusCode).toBe(401);
    const jar = await loggedIn();
    expect((await postJson(app, jar, '/api/auth/logout', {})).statusCode).toBe(403);
    expect(await meStatus(jar)).toBe(200);
  });
});

describe('POST /api/auth/logout-all', () => {
  it('revokes every session of the player immediately', async () => {
    app = buildTestApp(prisma);
    const a = await loggedIn();
    const b = await loggedIn();
    const res = await postJson(app, a, '/api/auth/logout-all', {}, { token: await fetchCsrf(app, a) });
    expect(res.statusCode).toBe(204);
    expect(await meStatus(a)).toBe(401);
    expect(await meStatus(b)).toBe(401);
    expect(await sessionCount()).toBe(0);
  });

  it('leaves another player sessions alone', async () => {
    app = buildTestApp(prisma);
    const a = await loggedIn();
    await prisma.session.create({
      data: { tokenHash: hashSessionToken(`${fx.prefix}-other`), playerId: fx.beneficiaryId, expiresAt: new Date(Date.now() + 60_000) },
    });
    await postJson(app, a, '/api/auth/logout-all', {}, { token: await fetchCsrf(app, a) });
    expect(await prisma.session.count({ where: { playerId: fx.beneficiaryId } })).toBe(1);
  });
});

describe('rate limits', () => {
  it('limits GET /api/auth/csrf per IP to CSRF_RATE_LIMIT_PER_MIN (5 here)', async () => {
    app = buildTestApp(prisma, { security: { csrfRateLimitPerMin: 5 } });
    const statuses: number[] = [];
    for (let i = 0; i < 6; i += 1) statuses.push((await app.inject({ url: '/api/auth/csrf' })).statusCode);
    expect(statuses).toEqual([200, 200, 200, 200, 200, 429]);
  });

  it('serves the CSRF token with no-store', async () => {
    app = buildTestApp(prisma);
    const res = await app.inject({ url: '/api/auth/csrf' });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(typeof (res.json() as { csrfToken: string }).csrfToken).toBe('string');
  });

  it('answers 429 on the 31st logout of one session', async () => {
    app = buildTestApp(prisma);
    const jar = await loggedIn();
    const token = await fetchCsrf(app, jar);
    const headers = { cookie: jar.header(), origin: TEST_WEB_ORIGIN, 'x-csrf-token': token };
    const statuses: number[] = [];
    for (let i = 0; i < 31; i += 1) {
      statuses.push((await app.inject({ method: 'POST', url: '/api/auth/logout', headers, payload: {} })).statusCode);
    }
    expect(statuses[0]).toBe(204);
    expect(statuses.slice(1, 30).every((s) => s === 401)).toBe(true);
    expect(statuses[30]).toBe(429);
  });
});
