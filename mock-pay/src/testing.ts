import type { MockPayConfig } from './config.js';
import type { Deps } from './dispatcher.js';

export const TEST_API_KEY = 'test-api-key-0123456789';
export const TEST_DEV_KEY = 'test-dev-key-0123456789';
export const TEST_WEBHOOK_SECRET = 'test-webhook-secret-0123456789';
export const TEST_NOW_MS = 1_800_000_000_000;

export function testConfig(overrides: Partial<MockPayConfig> = {}): MockPayConfig {
  return {
    port: 8081,
    webOrigin: 'http://localhost:5173',
    publicUrl: 'http://localhost:8081',
    webhookUrl: 'http://backend.test/internal/webhooks/mockpay',
    slowDelayMs: 30_000,
    devControls: true,
    webhookSecret: TEST_WEBHOOK_SECRET,
    apiKey: TEST_API_KEY,
    devKey: TEST_DEV_KEY,
    ...overrides,
  };
}

export interface RecordedCall { readonly body: string; readonly signature: string }

/** Fake fetch answering from a status queue (default 200) and recording each call. */
export function fakeFetch(statuses: number[] = []) {
  const calls: RecordedCall[] = [];
  const fetchFn = ((_url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    calls.push({ body: init.body as string, signature: headers['x-mockpay-signature'] ?? '' });
    return Promise.resolve(new Response(null, { status: statuses.shift() ?? 200 }));
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

/** Delays resolve at once and are recorded, so no test sleeps. The clock advances by each delay. */
export function fakeTime(startMs = TEST_NOW_MS) {
  const state = { nowMs: startMs, delays: [] as number[] };
  const deps: Pick<Deps, 'now' | 'delay'> = {
    now: () => state.nowMs,
    delay: (ms) => {
      state.delays.push(ms);
      state.nowMs += ms;
      return Promise.resolve();
    },
  };
  return { state, deps };
}
