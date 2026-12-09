import { describe, expect, it } from 'vitest';
import { ProviderUnavailableError } from '../../../shared/errors/index.js';
import { MockPayAdapter } from '../infrastructure/mockpay.adapter.js';

const ORDER = '3f1c0d52-6f0e-4d49-8f43-0d1f2f6c9a11';
const KEY = 'k'.repeat(32);

/** Recorded mock-pay replies (mock-pay/src/contract.ts shapes). */
const SESSION = {
  id: 'cs_1', status: 'open', redirectUrl: 'http://localhost:8081/pay/cs_1', amount: 1000, currency: 'USD',
  metadata: { order_id: ORDER },
};
const REFUND = { id: 're_1', sessionId: 'cs_1', status: 'refunded', amount: 1000 };

interface Call { url: string; init: RequestInit }

function adapterWith(reply: (call: Call) => Response | Promise<Response>, timeoutMs = 50): { adapter: MockPayAdapter; calls: Call[] } {
  const calls: Call[] = [];
  const fetchFn: typeof fetch = async (input, init) => {
    const call = { url: String(input), init: init ?? {} };
    calls.push(call);
    return reply(call);
  };
  return { adapter: new MockPayAdapter({ baseUrl: 'http://mock-pay:8081/', apiKey: KEY, fetchFn, timeoutMs }), calls };
}

const json = (status: number, body: unknown): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const input = { orderId: ORDER, amountMinor: 1000, currency: 'USD' };

describe('MockPayAdapter.createSession', () => {
  it('posts the amount with Bearer key and Idempotency-Key checkout:<order_id>, and maps the session', async () => {
    const { adapter, calls } = adapterWith(() => json(201, SESSION));
    expect(await adapter.createSession(input)).toEqual({ sessionId: 'cs_1', redirectUrl: SESSION.redirectUrl });
    const call = calls[0];
    expect(call?.url).toBe('http://mock-pay:8081/v1/sessions');
    const headers = new Headers(call?.init.headers);
    expect(headers.get('authorization')).toBe(`Bearer ${KEY}`);
    expect(headers.get('idempotency-key')).toBe(`checkout:${ORDER}`);
    expect(JSON.parse(String(call?.init.body))).toEqual({ amount: 1000, currency: 'USD', metadata: { order_id: ORDER } });
  });

  it('accepts the 200 of a repeated key', async () => {
    const { adapter } = adapterWith(() => json(200, SESSION));
    expect((await adapter.createSession(input)).sessionId).toBe('cs_1');
  });

  it('maps a 5xx, a 4xx, a network error and an invalid body to ProviderUnavailableError', async () => {
    for (const reply of [
      () => json(503, { error: { code: 'PROVIDER_UNAVAILABLE' } }),
      () => json(422, { error: { code: 'IDEMPOTENCY_KEY_REUSED' } }),
      () => json(201, { id: 'cs_1' }),
      () => new Response('<html>', { status: 200 }),
      () => { throw new TypeError('fetch failed'); },
    ]) {
      await expect(adapterWith(reply).adapter.createSession(input)).rejects.toBeInstanceOf(ProviderUnavailableError);
    }
  });

  it('times out when the provider does not answer in time', async () => {
    const slow = (call: Call): Promise<Response> =>
      new Promise((_, reject) => call.init.signal?.addEventListener('abort', () => reject(call.init.signal?.reason)));
    await expect(adapterWith(slow, 20).adapter.createSession(input)).rejects.toBeInstanceOf(ProviderUnavailableError);
  });
});

describe('MockPayAdapter.refund', () => {
  const refund = { orderId: ORDER, sessionId: 'cs_1' };

  it('posts the session with Idempotency-Key refund:<order_id>', async () => {
    const { adapter, calls } = adapterWith(() => json(201, REFUND));
    expect(await adapter.refund(refund)).toEqual({ ok: true });
    expect(new Headers(calls[0]?.init.headers).get('idempotency-key')).toBe(`refund:${ORDER}`);
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({ sessionId: 'cs_1' });
  });

  it('treats the 200 of a repeated key (already refunded) as success', async () => {
    expect(await adapterWith(() => json(200, REFUND)).adapter.refund(refund)).toEqual({ ok: true });
  });

  it('returns the provider status and code of a failure instead of throwing', async () => {
    const { adapter } = adapterWith(() => json(503, { error: { code: 'PROVIDER_UNAVAILABLE' } }));
    expect(await adapter.refund(refund)).toEqual({ ok: false, status: '503', code: 'PROVIDER_UNAVAILABLE' });
    expect(await adapterWith(() => json(409, { error: { code: 'SESSION_NOT_PAID' } }).clone()).adapter.refund(refund))
      .toEqual({ ok: false, status: '409', code: 'SESSION_NOT_PAID' });
  });

  it('reports a timeout, a network error and an invalid body as failures', async () => {
    const slow = (call: Call): Promise<Response> =>
      new Promise((_, reject) => call.init.signal?.addEventListener('abort', () => reject(call.init.signal?.reason)));
    expect(await adapterWith(slow, 20).adapter.refund(refund)).toMatchObject({ ok: false, code: 'TIMEOUT' });
    expect(await adapterWith(() => { throw new TypeError('x'); }).adapter.refund(refund)).toMatchObject({ ok: false, code: 'NETWORK' });
    expect(await adapterWith(() => json(200, { nope: 1 })).adapter.refund(refund)).toMatchObject({ ok: false, code: 'INVALID_RESPONSE' });
  });
});
