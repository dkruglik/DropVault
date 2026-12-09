import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyWebhookSignature } from '../domain/webhook-signature.js';

const SECRET = 's'.repeat(32);
const BODY = '{"id":"evt_1_succeeded"}';
const NOW = 1_800_000_000;

function sign(secret: string, body: string, t: number): string {
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
}

const check = (header: string | undefined, body = BODY, secret = SECRET) =>
  verifyWebhookSignature({ secret, rawBody: Buffer.from(body), header, nowSeconds: NOW, toleranceSeconds: 300 });

describe('verifyWebhookSignature (D30)', () => {
  it('accepts a valid signature', () => {
    expect(check(sign(SECRET, BODY, NOW))).toBe(true);
  });

  it('rejects a tampered body', () => {
    expect(check(sign(SECRET, BODY, NOW), '{"id":"evt_1_failed"}')).toBe(false);
  });

  it('rejects a signature made with the wrong secret', () => {
    expect(check(sign('x'.repeat(32), BODY, NOW))).toBe(false);
  });

  it('rejects a stale or far-future timestamp, accepts the edge of the tolerance', () => {
    expect(check(sign(SECRET, BODY, NOW - 301))).toBe(false);
    expect(check(sign(SECRET, BODY, NOW + 301))).toBe(false);
    expect(check(sign(SECRET, BODY, NOW - 300))).toBe(true);
  });

  it('rejects a missing, empty or malformed header', () => {
    for (const header of [undefined, '', 't=abc,v1=00', `t=${NOW}`, `v1=${'0'.repeat(64)}`, `t=${NOW},v1=zz`, `t=${NOW},v1=00`]) {
      expect(check(header)).toBe(false);
    }
  });
});
