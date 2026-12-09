import { ApiErrorSchema } from '@dropvault/shared';
import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildApp } from '../../../app.js';
import { ConflictError } from '../../../shared/errors/index.js';
import { frameworkErrors } from './error-mapper.js';
import { createLogger } from './logger.js';
import { parseOrThrow } from '../validation.js';

type Line = Record<string, unknown>;

let lines: Line[];
let app: FastifyInstance;

const stream = {
  write(chunk: string): void {
    lines.push(JSON.parse(chunk) as Line);
  },
};

function errorLine(): Line {
  const line = lines.find((l) => typeof l['type'] === 'string' && 'statusCode' in l);
  if (!line) throw new Error('no error line logged');
  return line;
}

function everything(): string {
  return JSON.stringify(lines);
}

function addRoutes(a: FastifyInstance): void {
  a.get('/x/:secret', () => ({ ok: true }));
  a.get('/gone/:secret', () => {
    throw Object.assign(new Error('gone zq-secret'), { statusCode: 410 });
  });
  a.get('/e1/:secret', () => {
    throw new Error('line1\nzq-secret');
  });
  a.get('/e2/:secret', () => {
    throw new Error('a\n    at zq-secret (x.ts:1:2)');
  });
  a.get('/e3/:secret', () => {
    const err = new Error('clean');
    err.message = 'now has zq-secret';
    throw err;
  });
  a.get('/e4/:secret', () => {
    const pgLike = Object.assign(new Error('duplicate key zq-secret'), { code: '23505' });
    throw new Error('wrapper', { cause: pgLike });
  });
  a.get('/conflict/:secret', () => {
    throw new ConflictError('SOLD_OUT', 'Sold out');
  });
  a.get('/limited/:secret', () => {
    throw { statusCode: 429, error: 'Too Many Requests', message: 'Rate limit zq-secret' };
  });
  a.get('/str/:secret', () => {
    throw 'zq-secret';
  });
  a.post('/body/:secret', (req) => parseOrThrow(z.object({ n: z.number() }), req.body));
}

beforeEach(async () => {
  lines = [];
  app = buildApp({ logStream: stream, logLevel: 'info' });
  addRoutes(app);
  await app.ready();
});
afterEach(() => app.close());

describe('request logging', () => {
  it('logs the route pattern for a matched request, never the url', async () => {
    await app.inject('/x/zq-secret?token=zq-secret');
    expect(lines.some((l) => JSON.stringify(l.req) === JSON.stringify({ method: 'GET', route: '/x/:secret', reqId: (l.req as Line)['reqId'] }))).toBe(true);
    expect(everything()).not.toContain('zq-secret');
  });

  it('logs <unmatched> for a 404, a 400 parse error and a thrown 410', async () => {
    const notFound = await app.inject('/x/zq-secret/extra');
    const bad = await app.inject({ method: 'POST', url: '/body/zq-secret', payload: '{bad', headers: { 'content-type': 'application/json' } });
    const gone = await app.inject('/gone/zq-secret');
    expect([notFound.statusCode, bad.statusCode, gone.statusCode]).toEqual([404, 400, 410]);
    expect(everything()).not.toContain('zq-secret');
    expect(everything()).toContain('<unmatched>');
  });

  it('logs <unmatched> and a constant message for a bad URL', async () => {
    const res = await app.inject('/x/%zz');
    expect(res.statusCode).toBe(400);
    expect(everything()).not.toContain('%zz');
    expect(lines.some((l) => l['msg'] === 'request error VALIDATION_FAILED' || l['msg'] === 'request error BAD_REQUEST')).toBe(true);
    expect(everything()).toContain('<unmatched>');
  });

  it('the request completed line carries only the status code and no url', async () => {
    await app.inject('/x/zq-secret');
    const done = lines.find((l) => l['msg'] === 'request completed');
    expect(done?.['res']).toEqual({ statusCode: 200 });
    expect(JSON.stringify(done)).not.toContain('/x/zq-secret');
  });
});

describe('5xx logging and bodies', () => {
  it.each(['e1', 'e2', 'e3', 'e4'])('route %s logs errorId and route, no message, no stack', async (name) => {
    const res = await app.inject(`/${name}/zq-secret`);
    const body = ApiErrorSchema.parse(res.json());
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({
      error: { code: 'INTERNAL', message: 'Something went wrong', errorId: body.error.errorId },
    });
    const line = errorLine();
    expect(line).toMatchObject({ errorId: body.error.errorId, where: `/${name}/:secret`, statusCode: 500, code: 'INTERNAL' });
    expect(line).not.toHaveProperty('stack');
    expect(line).not.toHaveProperty('frames');
    expect(everything()).not.toContain('zq-secret');
    expect(everything()).not.toContain('zq-secret');
  });

  it('logs the cause chain as {type, code}', async () => {
    await app.inject('/e4/zq-secret');
    expect(errorLine()['cause']).toEqual([{ type: 'Error', code: '23505' }]);
  });

  it('logs a thrown string with type string', async () => {
    const res = await app.inject('/str/zq-secret');
    expect(res.statusCode).toBe(500);
    expect(errorLine()).toMatchObject({ type: 'string', code: 'INTERNAL' });
    expect(everything()).not.toContain('zq-secret');
  });
});

describe('4xx logging and bodies', () => {
  it('logs an AppError with its own message', async () => {
    const res = await app.inject('/conflict/zq-secret');
    expect(res.statusCode).toBe(409);
    expect(ApiErrorSchema.parse(res.json()).error).toEqual({ code: 'SOLD_OUT', message: 'Sold out' });
    expect(lines.some((l) => l['msg'] === 'Sold out' && l['code'] === 'SOLD_OUT')).toBe(true);
  });

  it('answers a zod failure without the offending value', async () => {
    const res = await app.inject({ method: 'POST', url: '/body/zq-secret', payload: { n: 'zq-secret' } });
    expect(res.statusCode).toBe(400);
    expect(ApiErrorSchema.parse(res.json()).error).toEqual({
      code: 'VALIDATION_FAILED', message: 'Invalid request', fields: ['n'],
    });
    expect(everything()).not.toContain('zq-secret');
  });

  it('maps a rate limiter plain object to 429 RATE_LIMITED and logs type object', async () => {
    const res = await app.inject('/limited/zq-secret');
    expect(res.statusCode).toBe(429);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe('RATE_LIMITED');
    expect(errorLine()).toMatchObject({ type: 'object', code: 'RATE_LIMITED', statusCode: 429 });
    expect(everything()).not.toContain('zq-secret');
  });
});

describe('redaction', () => {
  it('censors sensitive keys in log objects', () => {
    app.log.info({ cookie: 'dv_session=zq-secret', authorization: 'Bearer zq-secret', password: 'zq-secret' }, 'x');
    expect(everything()).not.toContain('zq-secret');
  });
});

describe('err serializer', () => {
  it('logs only type and code for a raw err object, never message or stack', () => {
    app.log.error({ err: Object.assign(new Error('zq-secret'), { code: 'E_X' }) }, 'boom');
    const out = everything();
    expect(out).not.toContain('zq-secret');
    expect(out).not.toContain('stack');
    const line = lines.find((l) => l['msg'] === 'boom');
    expect(line?.['err']).toEqual({ type: 'Error', code: 'E_X' });
  });

  it('serializes a thrown non-Error without leaking it', () => {
    const log = createLogger({ stream });
    log.error({ err: 'zq-secret' }, 'boom');
    expect(everything()).not.toContain('zq-secret');
  });
});

describe('frameworkErrors', () => {
  it('logs where <unmatched> for a 5xx', () => {
    const log = createLogger({ stream });
    const request = { log, id: 'r1', method: 'GET' };
    const reply = { status: () => reply, send: () => reply };
    frameworkErrors(
      Object.assign(new Error('zq-secret'), { statusCode: 500 }) as never,
      request as never,
      reply as never,
    );
    expect(errorLine()).toMatchObject({ where: '<unmatched>', statusCode: 500 });
    expect(everything()).not.toContain('zq-secret');
  });
});
