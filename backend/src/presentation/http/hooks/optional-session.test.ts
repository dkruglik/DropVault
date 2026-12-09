import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildHookApp, FakeSessionReader, PLAYER_USER } from '../../../../tests/helpers/hook-app.js';
import { optionalSession } from './optional-session.js';
import { requireAuth } from './require-auth.js';
import { requireRole } from './require-role.js';

let app: FastifyInstance;

function build(): FastifyInstance {
  app = buildHookApp(new FakeSessionReader(new Map([['good', PLAYER_USER]])));
  app.get('/opt', { onRequest: [optionalSession] }, (request) => ({ user: request.user?.handle ?? null }));
  app.get('/auth', { onRequest: [requireAuth] }, (request) => ({ user: request.user?.handle ?? null }));
  app.get('/admin', { onRequest: [requireRole('admin')] }, () => ({ ok: true }));
  return app;
}

afterEach(async () => {
  await app.close();
});

const withCookie = (value: string): { cookie: string } => ({ cookie: `dv_session=${value}` });

describe('optionalSession', () => {
  it('sets request.user for a valid cookie', async () => {
    build();
    const res = await app.inject({ url: '/opt', headers: withCookie('good') });
    expect(res.json()).toEqual({ user: 'p' });
  });

  it.each([
    ['no cookie', {}],
    ['an expired or unknown token', withCookie('expired')],
    ['a tampered token', withCookie('goodx')],
  ])('continues anonymously with %s and never answers 401', async (_name, headers) => {
    build();
    const res = await app.inject({ url: '/opt', headers });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ user: null });
  });
});

describe('requireAuth and requireRole', () => {
  it('answers 401 UNAUTHENTICATED without a valid session and passes with one', async () => {
    build();
    const anon = await app.inject({ url: '/auth' });
    expect(anon.statusCode).toBe(401);
    expect((anon.json() as { error: { code: string } }).error.code).toBe('UNAUTHENTICATED');
    expect((await app.inject({ url: '/auth', headers: withCookie('good') })).statusCode).toBe(200);
  });

  it('answers 401 anonymous and 403 for the wrong role', async () => {
    build();
    expect((await app.inject({ url: '/admin' })).statusCode).toBe(401);
    expect((await app.inject({ url: '/admin', headers: withCookie('good') })).statusCode).toBe(403);
  });
});
