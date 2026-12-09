import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/** `X-MockPay-Signature: t=<unix>,v1=<hex>`; HMAC-SHA256 over `${t}.${rawBody}` (D30). */
export function signWebhook(secret: string, rawBody: string, unixSeconds: number): string {
  const v1 = createHmac('sha256', secret).update(`${unixSeconds}.${rawBody}`).digest('hex');
  return `t=${unixSeconds},v1=${v1}`;
}

export function sha256(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/** Constant-time comparison of a presented token's hash with a stored hash. */
export function matchesHash(presented: string, storedHash: Buffer): boolean {
  return timingSafeEqual(sha256(presented), storedHash);
}
