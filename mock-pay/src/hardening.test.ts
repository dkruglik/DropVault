import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { buildApp, type MockPayApp } from './app.js';
import { loadMockPayConfig } from './config.js';
import { readSecretFile } from './secrets.js';
import { installShutdown } from './shutdown.js';
import { fakeFetch, fakeTime, TEST_API_KEY, TEST_DEV_KEY, testConfig } from './testing.js';

const auth = (key: string, idem?: string) => ({
  authorization: `Bearer ${key}`,
  ...(idem === undefined ? {} : { 'idempotency-key': idem }),
});
function setup(overrides = {}, logStream?: { write: (c: string) => void }) {
  const f = fakeFetch();
  const t = fakeTime();
  const app = buildApp({
    config: testConfig(overrides), logLevel: logStream === undefined ? 'silent' : 'info',
    ...(logStream === undefined ? {} : { logStream }),
    deps: { ...t.deps, fetchFn: f.fetchFn },
  });
  return { app, ...f };
}
const session = async (app: MockPayApp, body = { amount: 1500, currency: 'eur', metadata: { order_id: 'o1' } }, key = 'k') =>
  app.inject({ method: 'POST', url: '/v1/sessions', headers: auth(TEST_API_KEY, key), payload: body });

describe('secret files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mp-secret-'));
  const file = (name: string, content: string) => {
    const p = join(dir, name);
    writeFileSync(p, content);
    return p;
  };
  it('reads a secret at the limit and trims one trailing newline before measuring', () => {
    expect(readSecretFile('V', file('a', 'x'.repeat(32)), 32)).toBe('x'.repeat(32));
    expect(readSecretFile('V', file('b', `${'x'.repeat(32)}\r\n`), 32)).toBe('x'.repeat(32));
    expect(() => readSecretFile('V', file('c', `${'x'.repeat(31)}\n`), 32)).toThrow(/V.*at least 32/);
  });
  it('names the variable, not the path, for a missing file', () => {
    expect(() => readSecretFile('MY_VAR', join(dir, 'missing'), 32)).toThrow(/MY_VAR/);
  });
  it('config requires 32 bytes (31 fails, 32 passes)', () => {
    const env = (n: number) => ({
      API_WEBHOOK_URL: 'http://b/x', DEV_CONTROLS: 'false',
      WEBHOOK_SIGNING_SECRET_FILE: file(`w${n}`, 'y'.repeat(n)), MOCKPAY_API_KEY_FILE: file(`k${n}`, 'y'.repeat(n)),
    });
    expect(() => loadMockPayConfig(env(31))).toThrow(/WEBHOOK_SIGNING_SECRET_FILE/);
    expect(loadMockPayConfig(env(32)).apiKey).toHaveLength(32);
  });
  it.each(['ftp://b/x', 'file:///etc/passwd'])('rejects API_WEBHOOK_URL %s', (url) => {
    expect(() => loadMockPayConfig({ API_WEBHOOK_URL: url }, () => 'z'.repeat(32))).toThrow(/API_WEBHOOK_URL/);
  });
});

describe('behaviour fixes', () => {
  it('a replayed payment.succeeded marks the session paid so the refund works; a later failed does not undo it', async () => {
    const { app } = setup();
    const id = (await session(app)).json<{ id: string }>().id;
    const deliver = (type: string) => app.inject({
      method: 'POST', url: `/dev/sessions/${id}/deliver`, headers: auth(TEST_DEV_KEY), payload: { events: [{ type }] },
    });
    await deliver('payment.succeeded');
    await deliver('payment.failed');
    await app.idle();
    const res = await app.inject({ method: 'POST', url: '/v1/refunds', headers: auth(TEST_API_KEY, 'r'), payload: { sessionId: id } });
    expect(res.statusCode).toBe(201);
  });

  it('answers 422 IDEMPOTENCY_KEY_REUSED when a key comes back with a different body', async () => {
    const { app } = setup();
    await session(app);
    const other = await session(app, { amount: 999, currency: 'eur', metadata: { order_id: 'o1' } });
    expect(other.statusCode).toBe(422);
    expect(other.json()).toEqual({ error: { code: 'IDEMPOTENCY_KEY_REUSED' } });
    const id = (await session(app)).json<{ id: string }>().id;
    const refund = (sessionId: string) => app.inject({ method: 'POST', url: '/v1/refunds', headers: auth(TEST_API_KEY, 'r'), payload: { sessionId } });
    await app.inject({ method: 'POST', url: `/dev/sessions/${id}/deliver`, headers: auth(TEST_DEV_KEY), payload: { events: [{ type: 'payment.succeeded' }] } });
    expect((await refund(id)).statusCode).toBe(201);
    expect((await refund('cs_other')).statusCode).toBe(422);
  });

  it('has no /dev routes when DEV_CONTROLS is off even if a dev key file was given', async () => {
    const cfg = loadMockPayConfig({
      API_WEBHOOK_URL: 'http://b/x', DEV_CONTROLS: 'false', MOCKPAY_DEV_KEY_FILE: '/d',
      WEBHOOK_SIGNING_SECRET_FILE: '/w', MOCKPAY_API_KEY_FILE: '/a',
    }, () => 'q'.repeat(32));
    expect(cfg.devKey).toBeUndefined();
    const { app } = setup({ devControls: false, devKey: undefined });
    const res = await app.inject({ method: 'POST', url: '/dev/refunds/fail-next', headers: auth('q'.repeat(32)), payload: { count: 1 } });
    expect(res.statusCode).toBe(404);
  });

  it('adds base-uri none to the pay page CSP', async () => {
    const { app } = setup();
    const id = (await session(app)).json<{ id: string }>().id;
    expect((await app.inject(`/pay/${id}`)).headers['content-security-policy']).toContain("base-uri 'none'");
  });
});

describe('logging', () => {
  it('logs an unexpected 500 as type, statusCode and code only, never the message', async () => {
    const lines: string[] = [];
    const { app } = setup({}, { write: (c) => void lines.push(c) });
    app.get('/boom', () => { throw Object.assign(new Error('zq-secret'), { code: 'BOOM_1' }); });
    expect((await app.inject('/boom')).statusCode).toBe(500);
    const text = lines.join('');
    expect(text).toContain('BOOM_1');
    expect(text).toContain('"statusCode":500');
    expect(text).not.toContain('zq-secret');
  });

  it('logs the last status when a delivery gives up', async () => {
    const lines: string[] = [];
    const f = fakeFetch(Array.from({ length: 10 }, () => 503));
    const t = fakeTime();
    const app = buildApp({ config: testConfig(), logLevel: 'info', logStream: { write: (c) => void lines.push(c) }, deps: { ...t.deps, fetchFn: f.fetchFn } });
    const id = (await session(app)).json<{ id: string }>().id;
    await app.inject({ method: 'POST', url: `/dev/sessions/${id}/deliver`, headers: auth(TEST_DEV_KEY), payload: { events: [{ type: 'payment.failed' }] } });
    await app.idle();
    expect(lines.join('')).toMatch(/gave up.*"lastStatus":"503"|"lastStatus":"503".*gave up/);
  });

  it('logs a constant message when a tracked job throws', async () => {
    const lines: string[] = [];
    const { app } = setup({}, { write: (c) => void lines.push(c) });
    // deliver with a fetch that throws synchronously is caught; force a job failure via a bad delay
    const t = fakeTime();
    const bad = buildApp({
      config: testConfig(), logLevel: 'info', logStream: { write: (c) => void lines.push(c) },
      deps: { ...t.deps, delay: () => Promise.reject(new Error('zq-secret')), fetchFn: fakeFetch([500]).fetchFn },
    });
    const id = (await session(bad)).json<{ id: string }>().id;
    await bad.inject({ method: 'POST', url: `/dev/sessions/${id}/deliver`, headers: auth(TEST_DEV_KEY), payload: { events: [{ type: 'payment.failed' }] } });
    await bad.idle();
    await app.close();
    expect(lines.join('')).toContain('background job failed');
    expect(lines.join('')).not.toContain('zq-secret');
  });
});

describe('shutdown drain', () => {
  it('waits for in-flight deliveries but only up to the bound', async () => {
    const order: string[] = [];
    const exit = vi.fn();
    const proc = new (await import('node:events')).EventEmitter();
    installShutdown(
      { close: () => { order.push('close'); return Promise.resolve(); }, idle: () => new Promise<void>(() => undefined) },
      proc, exit as unknown as (c: number) => void, () => Promise.resolve(),
    );
    proc.emit('SIGTERM');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    expect(order).toEqual(['close']);
  });
  it('closes after idle resolves', async () => {
    const order: string[] = [];
    const exit = vi.fn();
    const proc = new (await import('node:events')).EventEmitter();
    installShutdown(
      { close: () => { order.push('close'); return Promise.resolve(); }, idle: () => { order.push('idle'); return Promise.resolve(); } },
      proc, exit as unknown as (c: number) => void, () => new Promise<void>(() => undefined),
    );
    proc.emit('SIGINT');
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(0));
    expect(order).toEqual(['idle', 'close']);
  });
});
