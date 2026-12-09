import { createHmac, timingSafeEqual } from 'node:crypto';

export interface SignatureCheck {
  readonly secret: string;
  readonly rawBody: Buffer;
  /** `X-MockPay-Signature: t=<unix>,v1=<hex>` */
  readonly header: string | undefined;
  readonly nowSeconds: number;
  readonly toleranceSeconds: number;
}

const HEADER = /^t=(\d{1,12}),v1=([0-9a-f]{64})$/;

/** HMAC-SHA256 over `${t}.${rawBody}`, constant-time compare, bounded clock skew (D30). */
export function verifyWebhookSignature(check: SignatureCheck): boolean {
  const match = check.header === undefined ? null : HEADER.exec(check.header);
  if (match === null) return false;
  const [, t = '', v1 = ''] = match;
  if (Math.abs(check.nowSeconds - Number(t)) > check.toleranceSeconds) return false;
  const expected = createHmac('sha256', check.secret).update(`${t}.`).update(check.rawBody).digest();
  return timingSafeEqual(expected, Buffer.from(v1, 'hex'));
}
