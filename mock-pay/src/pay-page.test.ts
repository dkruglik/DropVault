import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { buildApp, type MockPayApp } from './app.js';
import { fakeFetch, fakeTime, TEST_API_KEY, TEST_DEV_KEY, TEST_NOW_MS, TEST_WEBHOOK_SECRET, testConfig } from './testing.js';

const ORIGIN = 'http://localhost:8081';

function setup(statuses: number[] = [], overrides = {}) {
  const f = fakeFetch(statuses);
  const t = fakeTime();
  const app = buildApp({ config: testConfig(overrides), logLevel: 'silent', deps: { ...t.deps, fetchFn: f.fetchFn } });
  return { app, ...f, ...t };
}

const bearer = (key: string) => ({ authorization: `Bearer ${key}` });
const post = (app: MockPayApp, url: string, key: string, payload: unknown, idem?: string) =>
  app.inject({
    method: 'POST', url, payload: payload as object,
    headers: { ...bearer(key), ...(idem === undefined ? {} : { 'idempotency-key': idem }) },
  });

async function newSession(app: MockPayApp, idem = 'checkout:o1') {
  const res = await post(app, '/v1/sessions', TEST_API_KEY, { amount: 1500, currency: 'eur', metadata: { order_id: 'o1' } }, idem);
  return res.json<{ id: string }>().id;
}
const click = (app: MockPayApp, id: string, action: string, origin: string | null = ORIGIN) =>
  app.inject({
    method: 'POST', url: `/pay/${id}/${action}`,
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...(origin === null ? {} : { origin }) },
  });

describe('sessions and auth', () => {
  it('creates a session and returns the same one for a repeated Idempotency-Key', async () => {
    const { app } = setup();
    const body = { amount: 1500, currency: 'eur', metadata: { order_id: 'o1' } };
    const first = await post(app, '/v1/sessions', TEST_API_KEY, body, 'k1');
    const again = await post(app, '/v1/sessions', TEST_API_KEY, body, 'k1');
    const other = await post(app, '/v1/sessions', TEST_API_KEY, body, 'k2');
    expect(first.statusCode).toBe(201);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual(first.json());
    expect(other.json<{ id: string }>().id).not.toBe(first.json<{ id: string }>().id);
    expect(first.json()).toMatchObject({ status: 'open', redirectUrl: expect.stringMatching(`^${ORIGIN}/pay/cs_`) });
  });

  it('requires an Idempotency-Key and a valid body', async () => {
    const { app } = setup();
    const noKey = await post(app, '/v1/sessions', TEST_API_KEY, { amount: 1, currency: 'eur', metadata: { order_id: 'o' } });
    const bad = await post(app, '/v1/sessions', TEST_API_KEY, { amount: -1 }, 'k');
    expect(noKey.statusCode).toBe(400);
    expect(noKey.json()).toEqual({ error: { code: 'IDEMPOTENCY_KEY_REQUIRED' } });
    expect(bad.statusCode).toBe(400);
  });

});

describe('key scopes', () => {
  it('checks each key against its scope: payments key on /dev and dev key on /v1 give 403, none or unknown 401', async () => {
    const { app } = setup();
    const id = await newSession(app);
    const body = { events: [{ type: 'payment.succeeded' }] };
    expect((await post(app, `/dev/sessions/${id}/deliver`, TEST_API_KEY, body)).json()).toEqual({ error: { code: 'INSUFFICIENT_SCOPE' } });
    expect((await post(app, `/dev/sessions/${id}/deliver`, TEST_API_KEY, body)).statusCode).toBe(403);
    expect((await post(app, '/v1/sessions', TEST_DEV_KEY, {}, 'k')).statusCode).toBe(403);
    expect((await post(app, '/v1/refunds', TEST_DEV_KEY, {}, 'k')).statusCode).toBe(403);
    expect((await post(app, '/v1/sessions', 'wrong-key-wrong-key', {}, 'k')).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/v1/sessions', payload: {} })).statusCode).toBe(401);
  });

});

describe('dev controls switch', () => {
  it('has no /dev routes when dev controls are off', async () => {
    const { app } = setup([], { devControls: false, devKey: undefined });
    expect((await post(app, '/dev/refunds/fail-next', TEST_DEV_KEY, { count: 1 })).statusCode).toBe(404);
  });
});

describe('pay page', () => {
  it('shows Succeed, Fail and Slow buttons with a restrictive CSP', async () => {
    const { app } = setup();
    const id = await newSession(app);
    const res = await app.inject(`/pay/${id}`);
    expect(res.statusCode).toBe(200);
    for (const a of ['succeed', 'fail', 'slow']) expect(res.body).toContain(`action="/pay/${id}/${a}"`);
    expect(res.headers['content-security-policy']).toContain('form-action');
    expect((await app.inject('/pay/cs_missing')).statusCode).toBe(404);
  });

  it('rejects a click from another origin or without Origin', async () => {
    const { app, calls } = setup();
    const id = await newSession(app);
    expect((await click(app, id, 'succeed', 'http://evil.test')).statusCode).toBe(403);
    expect((await click(app, id, 'succeed', null)).statusCode).toBe(403);
    await app.idle();
    expect(calls).toHaveLength(0);
  });

});

describe('pay page actions', () => {
  it('Succeed redirects with 303 to the web result page and sends one signed payment.succeeded', async () => {
    const { app, calls } = setup();
    const id = await newSession(app);
    const res = await click(app, id, 'succeed');
    await app.idle();
    expect(res.statusCode).toBe(303);
    expect(res.headers.location).toBe('http://localhost:5173/checkout/o1/result');
    expect(calls).toHaveLength(1);
    const event = JSON.parse(calls[0]!.body);
    expect(event).toMatchObject({ type: 'payment.succeeded', data: { sessionId: id, metadata: { order_id: 'o1' } } });
    const t = Math.floor(TEST_NOW_MS / 1000);
    const v1 = createHmac('sha256', TEST_WEBHOOK_SECRET).update(`${t}.${calls[0]!.body}`).digest('hex');
    expect(calls[0]!.signature).toBe(`t=${t},v1=${v1}`);
  });

  it('Fail sends payment.failed; a second click changes nothing', async () => {
    const { app, calls } = setup();
    const id = await newSession(app);
    await click(app, id, 'fail');
    await click(app, id, 'succeed');
    await app.idle();
    expect(calls.map((c) => JSON.parse(c.body).type)).toEqual(['payment.failed']);
  });

  it('Slow redirects at once and sends payment.succeeded only after SLOW_DELAY_MS', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const delays: number[] = [];
    const f = fakeFetch();
    const app = buildApp({
      config: testConfig({ slowDelayMs: 90_000 }), logLevel: 'silent',
      deps: { fetchFn: f.fetchFn, delay: (ms) => { delays.push(ms); return gate; } },
    });
    const id = await newSession(app);
    const res = await click(app, id, 'slow');
    expect(res.statusCode).toBe(303);
    expect(delays).toEqual([90_000]);
    expect(f.calls).toHaveLength(0);
    release();
    await app.idle();
    expect(f.calls).toHaveLength(1);
    expect(JSON.parse(f.calls[0]!.body).type).toBe('payment.succeeded');
  });
});

describe('webhook delivery', () => {
  it('retries a 404 with backoff and signs every attempt with the current time', async () => {
    const { app, calls, state } = setup([404, 404, 200]);
    const id = await newSession(app);
    await click(app, id, 'succeed');
    await app.idle();
    expect(calls).toHaveLength(3);
    expect(state.delays).toEqual([1000, 2000]);
    expect(new Set(calls.map((c) => c.body)).size).toBe(1);
    const stamps = calls.map((c) => /^t=(\d+),/.exec(c.signature)![1]);
    expect(stamps).toEqual([`${TEST_NOW_MS / 1000}`, `${TEST_NOW_MS / 1000 + 1}`, `${TEST_NOW_MS / 1000 + 3}`]);
  });

  it('gives up after the last backoff step', async () => {
    const { app, calls } = setup(Array.from({ length: 10 }, () => 500));
    const id = await newSession(app);
    await click(app, id, 'succeed');
    await app.idle();
    expect(calls).toHaveLength(6);
  });
});

describe('dev replay', () => {
  it('delivers events in the given order, repeated, with a stable event id and a fresh signature each time', async () => {
    const { app, calls, state } = setup();
    const id = await newSession(app);
    const res = await post(app, `/dev/sessions/${id}/deliver`, TEST_DEV_KEY, {
      events: [{ type: 'payment.failed' }, { type: 'payment.succeeded', delayMs: 5000 }], repeat: 3,
    });
    await app.idle();
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ scheduled: 6 });
    const events = calls.map((c) => JSON.parse(c.body) as { id: string; type: string });
    expect(events.map((e) => e.type)).toEqual([...Array(3).fill('payment.failed'), ...Array(3).fill('payment.succeeded')]);
    expect(new Set(events.map((e) => e.id)).size).toBe(2);
    expect(state.delays).toEqual([5000]);
    expect(calls[2]!.signature).not.toBe(calls[3]!.signature);
    expect((await post(app, '/dev/sessions/nope/deliver', TEST_DEV_KEY, { events: [{ type: 'payment.failed' }] })).statusCode).toBe(404);
  });
});

describe('refunds', () => {
  async function paid(app: MockPayApp) {
    const id = await newSession(app);
    await click(app, id, 'succeed');
    await app.idle();
    return id;
  }
  const refund = (app: MockPayApp, sessionId: string, key = 'refund:o1') =>
    post(app, '/v1/refunds', TEST_API_KEY, { sessionId }, key);

  it('refuses an unpaid or unknown session', async () => {
    const { app } = setup();
    const id = await newSession(app);
    expect((await refund(app, id)).json()).toEqual({ error: { code: 'SESSION_NOT_PAID' } });
    expect((await refund(app, 'cs_missing')).statusCode).toBe(404);
  });

  it('refunds a paid session; a repeated key returns the first result; another key sees "already refunded"', async () => {
    const { app } = setup();
    const id = await paid(app);
    const first = await refund(app, id);
    const again = await refund(app, id);
    const other = await refund(app, id, 'refund:other');
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({ sessionId: id, status: 'refunded', amount: 1500 });
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual(first.json());
    expect(other.json()).toEqual(first.json());
  });

  it('fail-next makes N refunds fail with 503 and stores nothing, so the same key later succeeds', async () => {
    const { app } = setup();
    const id = await paid(app);
    expect((await post(app, '/dev/refunds/fail-next', TEST_DEV_KEY, { count: 2 })).statusCode).toBe(200);
    expect((await refund(app, id)).statusCode).toBe(503);
    expect((await refund(app, id)).json()).toEqual({ error: { code: 'PROVIDER_UNAVAILABLE' } });
    const ok = await refund(app, id);
    expect(ok.statusCode).toBe(201);
    expect((await refund(app, id)).json()).toEqual(ok.json());
  });

  it('requires an Idempotency-Key', async () => {
    const { app } = setup();
    const id = await paid(app);
    expect((await post(app, '/v1/refunds', TEST_API_KEY, { sessionId: id })).statusCode).toBe(400);
  });
});
