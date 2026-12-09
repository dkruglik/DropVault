import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanupFixture } from '../../../../tests/helpers/db-cleanup.js';
import { createFixture, type Fixture } from '../../../../tests/helpers/fixtures.js';
import { CookieJar, fetchCsrf, loginAs, postJson } from '../../../../tests/helpers/http-session.js';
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
  fx = await createFixture(prisma, 'login');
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

const codeOf = (res: { json(): unknown }): string => (res.json() as { error: { code: string } }).error.code;

describe('POST /api/auth/login', () => {
  it('logs in against a hash made by the shared PasswordHasher and sets a hardened session cookie', async () => {
    app = buildTestApp(prisma);
    const jar = new CookieJar();
    const res = await loginAs(app, jar, handle, PASSWORD);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ user: { id: fx.buyerId, handle, role: 'player' } });
    expect(JSON.stringify(res.json())).not.toContain('passwordHash');
    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toMatch(/dv_session=/);
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Lax/);
    expect(setCookie).not.toMatch(/Secure/);
    const token = jar.get('dv_session') ?? '';
    const row = await prisma.session.findUnique({ where: { tokenHash: hashSessionToken(token) } });
    expect(row?.playerId).toBe(fx.buyerId);
    expect(row?.expiresAt.getTime()).toBeGreaterThan(Date.now() + 11 * 3_600_000);
  });

  it('marks the cookie Secure in production', async () => {
    app = buildTestApp(prisma, { security: { secureCookies: true } });
    const res = await loginAs(app, new CookieJar(), handle, PASSWORD);
    expect(String(res.headers['set-cookie'])).toMatch(/dv_session=[^;]*;.*Secure/);
  });

  it('answers the same generic 401 for a wrong password and an unknown handle', async () => {
    app = buildTestApp(prisma);
    const wrong = await loginAs(app, new CookieJar(), handle, 'not the password');
    const unknown = await loginAs(app, new CookieJar(), `${fx.prefix}-nobody`, PASSWORD);
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json()).toEqual(unknown.json());
    expect(codeOf(wrong)).toBe('INVALID_CREDENTIALS');
    expect(wrong.headers['set-cookie']).toBeUndefined();
  });

  it('rejects a body that is not {handle, password} with 400 and names only the fields', async () => {
    app = buildTestApp(prisma);
    const jar = new CookieJar();
    const token = await fetchCsrf(app, jar);
    const res = await postJson(app, jar, '/api/auth/login', { handle: 5, extra: 'secret-value' }, { token });
    expect(res.statusCode).toBe(400);
    expect(res.body).not.toContain('secret-value');
  });

});

describe('POST /api/auth/login sessions and limits', () => {
  it('rotates the session: a second login deletes the previous row and issues a new token', async () => {
    app = buildTestApp(prisma);
    const jar = new CookieJar();
    await loginAs(app, jar, handle, PASSWORD);
    const first = jar.get('dv_session') ?? '';
    const res = await loginAs(app, jar, handle, PASSWORD);
    expect(res.statusCode).toBe(200);
    const second = jar.get('dv_session') ?? '';
    expect(second).not.toBe(first);
    expect(await prisma.session.findUnique({ where: { tokenHash: hashSessionToken(first) } })).toBeNull();
    expect(await prisma.session.findUnique({ where: { tokenHash: hashSessionToken(second) } })).not.toBeNull();
  });

  it('requires the CSRF token: login without one is 403 and creates no session', async () => {
    app = buildTestApp(prisma);
    const before = await prisma.session.count({ where: { playerId: fx.buyerId } });
    const res = await postJson(app, new CookieJar(), '/api/auth/login', { handle, password: PASSWORD });
    expect(res.statusCode).toBe(403);
    expect(await prisma.session.count({ where: { playerId: fx.buyerId } })).toBe(before);
  });

  it('GET /api/auth/me reflects the session and is 401 without one', async () => {
    app = buildTestApp(prisma);
    const jar = new CookieJar();
    expect((await app.inject({ url: '/api/auth/me' })).statusCode).toBe(401);
    await loginAs(app, jar, handle, PASSWORD);
    const me = await app.inject({ url: '/api/auth/me', headers: { cookie: jar.header() } });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ user: { id: fx.buyerId, handle, displayName: 'buyer', role: 'player' } });
  });

  it('answers 429 on the 11th attempt for the same IP and handle, not for another handle', async () => {
    app = buildTestApp(prisma);
    const jar = new CookieJar();
    const token = await fetchCsrf(app, jar);
    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) {
      statuses.push((await postJson(app, jar, '/api/auth/login', { handle, password: 'bad' }, { token })).statusCode);
    }
    expect(statuses.slice(0, 10)).toEqual(Array<number>(10).fill(401));
    expect(statuses[10]).toBe(429);
    const other = await postJson(app, jar, '/api/auth/login', { handle: `${handle}-2`, password: 'bad' }, { token });
    expect(other.statusCode).toBe(401);
    expect(codeOf(await postJson(app, jar, '/api/auth/login', { handle, password: 'bad' }, { token }))).toBe('RATE_LIMITED');
  }, 60_000);
});
