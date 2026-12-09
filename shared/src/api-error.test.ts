import { describe, expect, it } from 'vitest';
import { ApiErrorSchema, SHARED_VERSION } from './index.js';

describe('ApiErrorSchema', () => {
  it('accepts {code, message}', () => {
    expect(ApiErrorSchema.safeParse({ error: { code: 'NOT_FOUND', message: 'Not found' } }).success).toBe(true);
  });

  it('accepts a 16-hex errorId and a fields string array', () => {
    const body = {
      error: { code: 'VALIDATION_FAILED', message: 'Invalid request', errorId: '0123456789abcdef', fields: ['a.b'] },
    };
    expect(ApiErrorSchema.safeParse(body).success).toBe(true);
  });

  it('rejects a non-hex or wrong-length errorId', () => {
    const make = (errorId: string) => ({ error: { code: 'INTERNAL', message: 'x', errorId } });
    expect(ApiErrorSchema.safeParse(make('zzzzzzzzzzzzzzzz')).success).toBe(false);
    expect(ApiErrorSchema.safeParse(make('0123')).success).toBe(false);
    expect(ApiErrorSchema.safeParse(make('0123456789ABCDEF')).success).toBe(false);
  });

  it('rejects extra keys at both levels', () => {
    expect(ApiErrorSchema.safeParse({ error: { code: 'X', message: 'm', extra: 1 } }).success).toBe(false);
    expect(ApiErrorSchema.safeParse({ error: { code: 'X', message: 'm' }, other: 1 }).success).toBe(false);
  });

  it('rejects non-string fields entries', () => {
    expect(ApiErrorSchema.safeParse({ error: { code: 'X', message: 'm', fields: [1] } }).success).toBe(false);
  });
});

describe('SHARED_VERSION', () => {
  it('is 1', () => {
    expect(SHARED_VERSION).toBe(1);
  });
});
