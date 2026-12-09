import { ApiErrorSchema } from '@dropvault/shared';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  AppError, ConflictError, ForbiddenError, NotFoundError, ProviderUnavailableError, UnauthenticatedError,
  ValidationError,
} from '../../../shared/errors/index.js';
import { buildApp } from '../../../app.js';
import { parseOrThrow } from '../validation.js';
import { mapError, toApiBody } from './error-mapper.js';

function plain(statusCode: number, extra: Record<string, unknown> = {}): Error {
  return Object.assign(new Error('library text with /secret/path'), { statusCode, ...extra });
}

describe('mapError: status table for non-AppError 4xx', () => {
  it.each([
    [400, 'VALIDATION_FAILED', 'Invalid request'],
    [401, 'UNAUTHENTICATED', 'Authentication required'],
    [403, 'FORBIDDEN', 'Forbidden'],
    [404, 'NOT_FOUND', 'Not found'],
    [413, 'PAYLOAD_TOO_LARGE', 'Payload too large'],
    [415, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported media type'],
    [429, 'RATE_LIMITED', 'Too many requests'],
    [418, 'BAD_REQUEST', 'Bad request'],
    [409, 'BAD_REQUEST', 'Bad request'],
  ])('%i -> %s with a constant message', (status, code, message) => {
    const mapped = mapError(plain(status));
    expect(mapped).toMatchObject({ statusCode: status, code, message });
    expect(mapped.fields).toBeUndefined();
    expect(mapped.errorId).toBeUndefined();
  });

  it('maps an FST_CSRF_* error to CSRF_INVALID', () => {
    const mapped = mapError(plain(403, { code: 'FST_CSRF_INVALID_TOKEN' }));
    expect(mapped).toMatchObject({ statusCode: 403, code: 'CSRF_INVALID' });
  });

  it('maps a plain object with statusCode 429 (the rate limiter) to RATE_LIMITED', () => {
    expect(mapError({ statusCode: 429, error: 'Too Many Requests', message: 'x' })).toMatchObject({
      statusCode: 429, code: 'RATE_LIMITED',
    });
  });
});

describe('mapError: AppError and 5xx', () => {
  it('keeps the code and constant message of a 4xx AppError', () => {
    expect(mapError(new ConflictError('SOLD_OUT', 'Sold out'))).toMatchObject({
      statusCode: 409, code: 'SOLD_OUT', message: 'Sold out',
    });
    expect(mapError(new UnauthenticatedError())).toMatchObject({ statusCode: 401, code: 'UNAUTHENTICATED' });
    expect(mapError(new ForbiddenError())).toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
    expect(mapError(new NotFoundError())).toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
  });

  it('maps ValidationError to VALIDATION_FAILED with fields', () => {
    const mapped = mapError(new ValidationError(['a', 'b.0']));
    expect(mapped).toMatchObject({ statusCode: 400, code: 'VALIDATION_FAILED', message: 'Invalid request' });
    expect(mapped.fields).toEqual(['a', 'b.0']);
  });

  it('maps ProviderUnavailableError to 502 PROVIDER_UNAVAILABLE with errorId', () => {
    const mapped = mapError(new ProviderUnavailableError());
    expect(mapped).toMatchObject({
      statusCode: 502,
      code: 'PROVIDER_UNAVAILABLE',
      message: 'The payment provider is unavailable, try again',
    });
    expect(mapped.errorId).toMatch(/^[0-9a-f]{16}$/);
  });

  it('maps every other 5xx, including a non-AppError with statusCode 502, to INTERNAL', () => {
    for (const err of [new Error('db down'), plain(500), plain(502), plain(503), 'text', null]) {
      const mapped = mapError(err);
      expect(mapped).toMatchObject({ code: 'INTERNAL', message: 'Something went wrong' });
      expect(mapped.statusCode).toBeGreaterThanOrEqual(500);
      expect(mapped.errorId).toMatch(/^[0-9a-f]{16}$/);
    }
  });

  it('keeps the thrown 5xx statusCode of a non-AppError', () => {
    expect(mapError(plain(502)).statusCode).toBe(502);
  });

  it('is a subclass check: every typed error is an AppError', () => {
    expect(new ValidationError([])).toBeInstanceOf(AppError);
    expect(new ProviderUnavailableError()).toBeInstanceOf(AppError);
  });
});

describe('toApiBody', () => {
  it('produces bodies that parse with ApiErrorSchema and never carry err.message', () => {
    const mapped = mapError(plain(500));
    const body = toApiBody(mapped);
    expect(ApiErrorSchema.safeParse(body).success).toBe(true);
    expect(JSON.stringify(body)).not.toContain('secret/path');
    expect(body.error.errorId).toBe(mapped.errorId);
  });
});

describe('parseOrThrow', () => {
  const schema = z.object({ quantity: z.number().int().min(1), nested: z.object({ id: z.string() }) });

  it('returns the parsed value', () => {
    expect(parseOrThrow(schema, { quantity: 2, nested: { id: 'x' } })).toEqual({ quantity: 2, nested: { id: 'x' } });
  });

  it('throws ValidationError with the issue paths and no values', () => {
    try {
      parseOrThrow(schema, { quantity: 'secret-abc', nested: {} });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).fields).toEqual(['quantity', 'nested.id']);
      expect(JSON.stringify(mapError(err))).not.toContain('secret-abc');
    }
  });
});

describe('error handlers through the app', () => {
  it('answers a ProviderUnavailableError with 502 and an ApiErrorSchema body', async () => {
    const app = buildApp({ logLevel: 'silent' });
    app.get('/p', () => {
      throw new ProviderUnavailableError();
    });
    const res = await app.inject('/p');
    expect(res.statusCode).toBe(502);
    expect(ApiErrorSchema.parse(res.json()).error.code).toBe('PROVIDER_UNAVAILABLE');
    await app.close();
  });

  it('answers an unknown route with the constant 404 body', async () => {
    const app = buildApp({ logLevel: 'silent' });
    const res = await app.inject('/nope/abc');
    expect(res.statusCode).toBe(404);
    expect(ApiErrorSchema.parse(res.json()).error).toEqual({ code: 'NOT_FOUND', message: 'route not found' });
    await app.close();
  });

  it('serves /healthz with the shared version', async () => {
    const app = buildApp({ logLevel: 'silent' });
    const res = await app.inject('/healthz');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ sharedVersion: 1 });
    await app.close();
  });
});
