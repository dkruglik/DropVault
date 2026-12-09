import { timingSafeEqual } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';

vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, timingSafeEqual: vi.fn(actual.timingSafeEqual) };
});
import { PasswordHasher } from './password-hasher.js';

describe('PasswordHasher (D40, real parameters)', () => {
  const hasher = new PasswordHasher();

  it('hashes and verifies with N=2^15 without a maxmem error', async () => {
    const stored = await hasher.hash('correct horse');
    expect(await hasher.verify('correct horse', stored)).toBe(true);
  });

  it('rejects a wrong password', async () => {
    const stored = await hasher.hash('correct horse');
    expect(await hasher.verify('wrong horse', stored)).toBe(false);
  });

  it('stores scrypt$N$r$p$salt$key and round-trips the format', async () => {
    const stored = await hasher.hash('x');
    const parts = stored.split('$');
    expect(parts).toHaveLength(6);
    expect(parts.slice(0, 4)).toEqual(['scrypt', '32768', '8', '1']);
    expect(Buffer.from(parts[4] ?? '', 'base64url')).toHaveLength(16);
    expect(Buffer.from(parts[5] ?? '', 'base64url')).toHaveLength(64);
  });

  it('uses a fresh salt per hash', async () => {
    expect(await hasher.hash('same')).not.toBe(await hasher.hash('same'));
  });

  it('returns false for malformed stored values instead of throwing', async () => {
    expect(await hasher.verify('x', 'not-a-hash')).toBe(false);
    expect(await hasher.verify('x', 'scrypt$32768$8$1$abc')).toBe(false);
    expect(await hasher.verify('x', 'bcrypt$32768$8$1$AAAA$BBBB')).toBe(false);
  });

  it('returns false for a stored key of the wrong length and for an equal-length different key', async () => {
    const stored = await hasher.hash('correct horse');
    const parts = stored.split('$');
    const shortKey = Buffer.from(parts[5] ?? '', 'base64url').subarray(0, 32).toString('base64url');
    expect(await hasher.verify('correct horse', [...parts.slice(0, 5), shortKey].join('$'))).toBe(false);
    const flipped = Buffer.from(parts[5] ?? '', 'base64url');
    flipped[0] = (flipped[0] ?? 0) ^ 0xff;
    expect(await hasher.verify('correct horse', [...parts.slice(0, 5), flipped.toString('base64url')].join('$'))).toBe(false);
  });

  it('compares the derived key with timingSafeEqual', async () => {
    const spy = vi.mocked(timingSafeEqual);
    const stored = await hasher.hash('correct horse');
    spy.mockClear();
    expect(await hasher.verify('correct horse', stored)).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    const [derived, expected] = spy.mock.calls[0] ?? [];
    expect((derived as Buffer).length).toBe((expected as Buffer).length);
  });
});
