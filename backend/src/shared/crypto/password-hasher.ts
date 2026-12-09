import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';

const N = 2 ** 15;
const R = 8;
const P = 1;
const SALT_BYTES = 16;
const KEY_BYTES = 64;
/** scrypt needs 128 * N * r = 32 MiB, above Node's default 32 MiB limit (D40). */
const MAXMEM = 64 * 1024 * 1024;
const OPTIONS: ScryptOptions = { N, r: R, p: P, maxmem: MAXMEM };

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_BYTES, OPTIONS, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

/** Password hashing with the standard-library scrypt KDF; stored as `scrypt$N$r$p$salt$key` (D40). */
export class PasswordHasher {
  async hash(password: string): Promise<string> {
    const salt = randomBytes(SALT_BYTES);
    const key = await derive(password, salt);
    return ['scrypt', N, R, P, salt.toString('base64url'), key.toString('base64url')].join('$');
  }

  async verify(password: string, stored: string): Promise<boolean> {
    const parts = stored.split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
    if (parts[1] !== String(N) || parts[2] !== String(R) || parts[3] !== String(P)) return false;
    const salt = Buffer.from(parts[4] ?? '', 'base64url');
    const expected = Buffer.from(parts[5] ?? '', 'base64url');
    if (salt.length !== SALT_BYTES || expected.length !== KEY_BYTES) return false;
    return timingSafeEqual(await derive(password, salt), expected);
  }
}
