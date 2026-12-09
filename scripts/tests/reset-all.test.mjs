import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSandbox, isWindows } from './helpers/run-script.mjs';

let sandbox;
let secret;

beforeEach(() => {
  sandbox = createSandbox();
  mkdirSync(path.join(sandbox.repo, '.secrets', 'backend'), { recursive: true });
  secret = path.join(sandbox.repo, '.secrets', 'backend', 'pg_password');
  writeFileSync(secret, 'old');
});
afterEach(() => sandbox.cleanup());

const compose = () => sandbox.logLines().filter((l) => l.startsWith('docker compose') && !l.startsWith('docker compose version'));

describe.skipIf(isWindows)('reset --all', () => {
  it('answering n exits 5 and leaves .secrets/ and the volumes alone', () => {
    const result = sandbox.run(['reset', '--all'], { env: { DV_TEST_TTY: '1' }, input: 'n\n' });
    expect(result.status).toBe(5);
    expect(existsSync(secret)).toBe(true);
    expect(compose()).toEqual([]);
  });

  it('exits 5 without reading stdin when there is no terminal and no --yes', () => {
    const result = sandbox.run(['reset', '--all'], { input: 'y\n' });
    expect(result.status).toBe(5);
    expect(existsSync(secret)).toBe(true);
    expect(compose()).toEqual([]);
  });

  it('--yes runs down --volumes, deletes .secrets/, then up, in that order', () => {
    const result = sandbox.run(['reset', '--all', '--yes'], { env: { STUB_AFTER_DOWN: path.join(sandbox.root, 'down-ran') } });
    expect(result.status).toBe(0);
    expect(existsSync(secret)).toBe(false);
    const calls = compose();
    expect(calls.indexOf('docker compose down --volumes')).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf('docker compose down --volumes')).toBeLessThan(calls.indexOf('docker compose up -d --build --wait'));
  });

  it('answering y on a terminal proceeds', () => {
    const result = sandbox.run(['reset', '--all'], { env: { DV_TEST_TTY: '1' }, input: 'y\n' });
    expect(result.status).toBe(0);
    expect(compose()).toContain('docker compose down --volumes');
  });
});
