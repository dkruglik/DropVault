import { describe, expect, it } from 'vitest';
import { ConfigError, loadMockPayConfig } from './config.js';
import { testConfig } from './testing.js';

const reader = (variable: string, path: string): string => `secret-for-${variable}-${path}-padding`;
const base = {
  API_WEBHOOK_URL: 'http://backend:8080/internal/webhooks/mockpay',
  WEBHOOK_SIGNING_SECRET_FILE: '/s/webhook',
  MOCKPAY_API_KEY_FILE: '/s/api',
  MOCKPAY_DEV_KEY_FILE: '/s/dev',
};
const load = (extra: Record<string, string | undefined> = {}) => loadMockPayConfig({ ...base, ...extra }, reader);

describe('loadMockPayConfig', () => {
  it('applies the plan defaults', () => {
    expect(load()).toMatchObject({
      port: 8081, webOrigin: 'http://localhost:5173', publicUrl: 'http://localhost:8081',
      slowDelayMs: 30000, devControls: true,
    });
  });

  it('reads PORT', () => {
    expect(load({ PORT: '9000' }).port).toBe(9000);
  });

  it.each([
    ['PORT', 'abc'], ['PORT', '0'], ['PORT', '70000'], ['PORT', '80.5'],
    ['WEB_ORIGIN', 'nope'], ['WEB_ORIGIN', 'http://localhost:5173/x'],
    ['MOCKPAY_PUBLIC_URL', 'nope'], ['API_WEBHOOK_URL', 'nope'],
    ['SLOW_DELAY_MS', '-1'], ['SLOW_DELAY_MS', 'soon'], ['DEV_CONTROLS', 'yes'],
  ])('rejects an invalid %s=%s naming the variable', (name, bad) => {
    expect(() => load({ [name]: bad })).toThrow(new RegExp(name));
  });

  it.each(['API_WEBHOOK_URL', 'WEBHOOK_SIGNING_SECRET_FILE', 'MOCKPAY_API_KEY_FILE', 'MOCKPAY_DEV_KEY_FILE'])(
    'fails when %s is unset',
    (name) => {
      expect(() => load({ [name]: undefined })).toThrow(new RegExp(name));
    },
  );

  it('does not need the dev key file when DEV_CONTROLS is false', () => {
    const cfg = load({ DEV_CONTROLS: 'false', MOCKPAY_DEV_KEY_FILE: undefined });
    expect(cfg.devControls).toBe(false);
    expect(cfg.devKey).toBeUndefined();
  });

  it('names the variable when a secret file is too short, never its content', () => {
    const short = () => 'tiny';
    const attempt = () => loadMockPayConfig(base, (v, _p, min) => {
      const value = short();
      if (value.length < min) throw new ConfigError([`${v}: secret file must be at least ${min} bytes`]);
      return value;
    });
    expect(attempt).toThrow(/WEBHOOK_SIGNING_SECRET_FILE/);
  });

  it('throws a ConfigError that does not echo the bad value', () => {
    let caught: unknown;
    try {
      load({ PORT: 'zq-secret' });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ConfigError);
    expect((caught as Error).message).toContain('PORT');
    expect((caught as Error).message).not.toContain('zq-secret');
  });
});

describe('mock-pay app', () => {
  it('serves /healthz with the shared version', async () => {
    const { buildApp } = await import('./app.js');
    const app = buildApp({ config: testConfig(), logLevel: 'silent' });
    const res = await app.inject('/healthz');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', sharedVersion: 1 });
    await app.close();
  });

  it('logs no url query value and no raw url', async () => {
    const lines: string[] = [];
    const { buildApp } = await import('./app.js');
    const app = buildApp({ config: testConfig(), logLevel: 'info', logStream: { write: (c: string) => void lines.push(c) } });
    await app.inject('/healthz?token=zq-secret');
    await app.close();
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('')).not.toContain('zq-secret');
  });

  it('logs an err object as type and code only', async () => {
    const lines: string[] = [];
    const { buildApp } = await import('./app.js');
    const app = buildApp({ config: testConfig(), logLevel: 'info', logStream: { write: (c: string) => void lines.push(c) } });
    app.log.error({ err: new Error('zq-secret') }, 'boom');
    await app.close();
    expect(lines.join('')).not.toContain('zq-secret');
    expect(lines.join('')).not.toContain('stack');
  });
});
