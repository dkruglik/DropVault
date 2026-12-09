import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSandbox, isWindows } from './helpers/run-script.mjs';

const PASSWORD = 'FIXTUREPASSWORD234567';
let sandbox;

beforeEach(() => {
  sandbox = createSandbox();
  mkdirSync(path.join(sandbox.repo, '.secrets'));
  writeFileSync(path.join(sandbox.repo, '.secrets', 'demo_password'), `${PASSWORD}\n`);
});
afterEach(() => sandbox.cleanup());

describe.skipIf(isWindows)('urls', () => {
  it('prints the URLs and handles, but not the password, without a terminal', () => {
    const result = sandbox.run(['urls']);
    expect(result.status).toBe(0);
    for (const url of ['http://localhost:5173', 'http://localhost:8080', 'http://localhost:8080/healthz', 'http://localhost:8081', 'http://localhost:8025']) {
      expect(result.stdout).toContain(url);
    }
    expect(result.stdout).toContain('player10');
    expect(result.stdout).not.toContain(PASSWORD);
  });

  it('prints the password from .secrets/demo_password with --show-password', () => {
    expect(sandbox.run(['urls', '--show-password']).stdout).toContain(PASSWORD);
  });

  it('prints the password on a terminal', () => {
    expect(sandbox.run(['urls'], { env: { DV_TEST_TTY: '1' } }).stdout).toContain(PASSWORD);
  });

  it('never puts the password in --json, even with --show-password or a terminal', () => {
    for (const extra of [[], ['--show-password']]) {
      const result = sandbox.run(['urls', '--json', ...extra], { env: { DV_TEST_TTY: '1' } });
      expect(result.stdout).not.toContain(PASSWORD);
      expect(JSON.parse(result.stdout).frontend).toBe('http://localhost:5173');
    }
  });
});
