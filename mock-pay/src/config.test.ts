import { describe, expect, it } from 'vitest';
import { ConfigError, loadMockPayConfig } from './config.js';

describe('loadMockPayConfig', () => {
  it('defaults PORT to 8081 when unset', () => {
    expect(loadMockPayConfig({}).port).toBe(8081);
  });

  it('reads PORT', () => {
    expect(loadMockPayConfig({ PORT: '9000' }).port).toBe(9000);
  });

  it.each(['abc', '0', '70000', '80.5'])('rejects an invalid PORT %s', (bad) => {
    expect(() => loadMockPayConfig({ PORT: bad })).toThrow(/PORT/);
  });

  it('throws a ConfigError that does not echo the bad value', () => {
    let caught: unknown;
    try {
      loadMockPayConfig({ PORT: 'zq-secret' });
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
    const app = buildApp({ logLevel: 'silent' });
    const res = await app.inject('/healthz');
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ status: 'ok', sharedVersion: 1 });
    await app.close();
  });

  it('logs no url query value and no raw url', async () => {
    const lines: string[] = [];
    const { buildApp } = await import('./app.js');
    const app = buildApp({ logLevel: 'info', logStream: { write: (c: string) => void lines.push(c) } });
    await app.inject('/healthz?token=zq-secret');
    await app.close();
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('')).not.toContain('zq-secret');
  });

  it('logs an err object as type and code only', async () => {
    const lines: string[] = [];
    const { buildApp } = await import('./app.js');
    const app = buildApp({ logLevel: 'info', logStream: { write: (c: string) => void lines.push(c) } });
    app.log.error({ err: new Error('zq-secret') }, 'boom');
    await app.close();
    expect(lines.join('')).not.toContain('zq-secret');
    expect(lines.join('')).not.toContain('stack');
  });
});
