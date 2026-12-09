import { createHash, randomBytes } from 'node:crypto';

/** An opaque 256-bit session token; only its hash is stored (D12). */
export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
