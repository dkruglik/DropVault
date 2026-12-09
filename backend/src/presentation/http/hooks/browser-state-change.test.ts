import type { FastifyInstance } from 'fastify';
import { FakeClock, SystemClock, type Clock } from '../../../shared/clock/index.js';
import { afterEach, describe, expect, it } from 'vitest';
import { buildHookApp, FakeSessionReader, PLAYER_USER } from '../../../../tests/helpers/hook-app.js';
import { CookieJar, fetchCsrf, postJson, TEST_WEB_ORIGIN } from '../../../../tests/helpers/http-session.js';
import { SESSION_COOKIE, issueAnonymousSubject, csrfSubjectOf } from './cookies.js';
import { browserStateChangeHooks } from './browser-state-change.js';

let app: FastifyInstance;

function build(clock: Clock = new SystemClock()): FastifyInstance {
  app = buildHookApp(new FakeSessionReader(new Map([['tok-1', PLAYER_USER]])), false, clock);
  app.get('/api/auth/csrf', async (request, reply) => {
    const subject = csrfSubjectOf(request) ?? issueAnonymousSubject(request, reply);
    return { csrfToken: reply.generateCsrf({ userInfo: subject }) };
  });
  app.post('/api/auth/login', { onRequest: [...browserStateChangeHooks] }, async (_request, reply) => {
    void reply.setCookie(SESSION_COOKIE, 'tok-1', { path: '/' });
    return { ok: true };
  });
  app.post('/api/thing', { onRequest: [...browserStateChangeHooks] }, () => ({ ok: true }));
  return app;
}

afterEach(async () => {
  await app.close();
});

const codeOf = (res: { json(): unknown }): string => (res.json() as { error: { code: string } }).error.code;

describe('browserStateChangeHooks (REQ-34)', () => {
  it('rejects a missing token with 403 CSRF_INVALID', async () => {
    build();
    const jar = new CookieJar();
    await fetchCsrf(app, jar);
    const res = await postJson(app, jar, '/api/thing', {});
    expect(res.statusCode).toBe(403);
    expect(codeOf(res)).toBe('CSRF_INVALID');
  });

  it('rejects an invalid token and a request with no csrf cookie at all', async () => {
    build();
    const jar = new CookieJar();
    await fetchCsrf(app, jar);
    expect(codeOf(await postJson(app, jar, '/api/thing', {}, { token: 'nope' }))).toBe('CSRF_INVALID');
    const none = await postJson(app, new CookieJar(), '/api/thing', {}, { token: 'nope' });
    expect(none.statusCode).toBe(403);
    expect(codeOf(none)).toBe('CSRF_INVALID');
  });

  it('rejects a foreign or missing Origin with 403 ORIGIN_INVALID, even with a valid token', async () => {
    build();
    const jar = new CookieJar();
    const token = await fetchCsrf(app, jar);
    for (const origin of ['https://evil.example', `${TEST_WEB_ORIGIN}.evil.example`]) {
      const res = await postJson(app, jar, '/api/thing', {}, { token, origin });
      expect(res.statusCode).toBe(403);
      expect(codeOf(res)).toBe('ORIGIN_INVALID');
    }
    const noOrigin = await app.inject({
      method: 'POST', url: '/api/thing', headers: { cookie: jar.header(), 'x-csrf-token': token }, payload: {},
    });
    expect(codeOf(noOrigin)).toBe('ORIGIN_INVALID');
  });

  it('passes a valid token from the allowed Origin', async () => {
    build();
    const jar = new CookieJar();
    const token = await fetchCsrf(app, jar);
    const res = await postJson(app, jar, '/api/thing', {}, { token });
    expect(res.statusCode).toBe(200);
  });

});

describe('browserStateChangeHooks anonymous and bound tokens', () => {
  it('accepts an anonymous dv_anon token for login, then rejects it after login and accepts a fresh one', async () => {
    build();
    const jar = new CookieJar();
    const anonToken = await fetchCsrf(app, jar);
    expect(jar.get('dv_anon')).toBeDefined();
    const login = await postJson(app, jar, '/api/auth/login', {}, { token: anonToken });
    expect(login.statusCode).toBe(200);
    expect(jar.get(SESSION_COOKIE)).toBe('tok-1');
    expect(codeOf(await postJson(app, jar, '/api/thing', {}, { token: anonToken }))).toBe('CSRF_INVALID');
    const fresh = await fetchCsrf(app, jar);
    expect((await postJson(app, jar, '/api/thing', {}, { token: fresh })).statusCode).toBe(200);
  });

  it('does not accept a token issued for another browser', async () => {
    build();
    const a = new CookieJar();
    const b = new CookieJar();
    const tokenA = await fetchCsrf(app, a);
    await fetchCsrf(app, b);
    const res = await postJson(app, b, '/api/thing', {}, { token: tokenA });
    expect(res.statusCode).toBe(403);
  });

  it('enforces the 30-minute dv_anon lifetime on the server', async () => {
    const clock = new FakeClock(new Date('2026-12-09T12:00:00Z'));
    build(clock);
    const jar = new CookieJar();
    const token = await fetchCsrf(app, jar);
    clock.advance(29 * 60_000);
    expect((await postJson(app, jar, '/api/thing', {}, { token })).statusCode).toBe(200);
    clock.advance(2 * 60_000);
    expect(codeOf(await postJson(app, jar, '/api/thing', {}, { token }))).toBe('CSRF_INVALID');
    const fresh = await fetchCsrf(app, jar);
    expect((await postJson(app, jar, '/api/thing', {}, { token: fresh })).statusCode).toBe(200);
  });

  it('does not accept a tampered dv_anon cookie', async () => {
    build();
    const jar = new CookieJar();
    const token = await fetchCsrf(app, jar);
    jar.set('dv_anon', `x${jar.get('dv_anon') ?? ''}`);
    const res = await postJson(app, jar, '/api/thing', {}, { token });
    expect(res.statusCode).toBe(403);
  });
});
