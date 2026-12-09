import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildHookApp, FakeSessionReader } from '../../../../tests/helpers/hook-app.js';

let app: FastifyInstance;

function build(): FastifyInstance {
  app = buildHookApp(new FakeSessionReader(new Map()));
  app.get('/api/x', () => ({ ok: true }));
  app.post('/internal/webhooks/x', () => ({ ok: true }));
  return app;
}

afterEach(async () => {
  await app.close();
});

describe('credential separation (rule 41/43 domains)', () => {
  it('rejects service credentials on /api routes', async () => {
    build();
    const bearer = await app.inject({ url: '/api/x', headers: { authorization: 'Bearer abc' } });
    expect(bearer.statusCode).toBe(401);
    const signed = await app.inject({ url: '/api/x', headers: { 'x-mockpay-signature': 'abc' } });
    expect(signed.statusCode).toBe(401);
    expect((await app.inject({ url: '/api/x' })).statusCode).toBe(200);
  });

  it('cannot be dodged with a percent-encoded path', async () => {
    build();
    const res = await app.inject({ url: '/%61pi/x', headers: { authorization: 'Bearer abc' } });
    expect(res.statusCode).not.toBe(200);
    const internal = await app.inject({ method: 'POST', url: '/%69nternal/webhooks/x', headers: { cookie: 'dv_session=abc' } });
    expect(internal.statusCode).not.toBe(200);
  });

  it('rejects a browser session cookie on /internal routes', async () => {
    build();
    const res = await app.inject({ method: 'POST', url: '/internal/webhooks/x', headers: { cookie: 'dv_session=abc' } });
    expect(res.statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/internal/webhooks/x' })).statusCode).toBe(200);
  });
});
