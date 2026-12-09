import { mkdirSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createSandbox, isWindows } from './helpers/run-script.mjs';

let sandbox;
const listeners = [];

async function holdPort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  listeners.push(server);
  return String(server.address().port);
}

afterEach(async () => {
  sandbox?.cleanup();
  await Promise.all(listeners.splice(0).map((s) => new Promise((resolve) => s.close(resolve))));
});

const mutating = () => sandbox.logLines().filter((l) => l.startsWith('docker compose') && !l.startsWith('docker compose version'));

describe.skipIf(isWindows)('usage errors (9)', () => {
  const cases = [['bogus'], ['install-prereqs', '--item'], ['doctor', '--mode', 'bad'], ['up', '--nope']];

  it('exit 9 before any stub is called', () => {
    sandbox = createSandbox();
    for (const args of cases) {
      const result = sandbox.run(args);
      expect(result.status, args.join(' ')).toBe(9);
      expect(result.stderr).toContain('usage:');
    }
    expect(sandbox.run(['doctor'], { env: { DV_CHECK_PORTS: 'abc' } }).status).toBe(9);
    expect(sandbox.logLines()).toEqual([]);
  });
});

describe.skipIf(isWindows)('unexpected errors (10, never 1)', () => {
  it('DV_TEST_FAIL_IN makes the named subcommand exit 10 with the line on stderr', () => {
    sandbox = createSandbox();
    for (const name of ['urls', 'doctor', 'up']) {
      const result = sandbox.run([name], { env: { DV_TEST_FAIL_IN: name } });
      expect(result.status, name).toBe(10);
      expect(result.stderr).toContain('unexpected error at line');
    }
  });

  it('up exits 10 when the failure happens inside the doctor subprocess', () => {
    sandbox = createSandbox();
    expect(sandbox.run(['up'], { env: { DV_TEST_FAIL_IN: 'doctor' } }).status).toBe(10);
  });
});

describe.skipIf(isWindows)('doctor codes through up', () => {
  it('a missing prerequisite wins over a port conflict (2)', async () => {
    sandbox = createSandbox({ stubs: { git: null } });
    const result = sandbox.run(['doctor'], { env: { DV_CHECK_PORTS: await holdPort() } });
    expect(result.status).toBe(2);
  });

  it('up relays doctor 3 and the ERR trap does not fire', async () => {
    sandbox = createSandbox();
    const result = sandbox.run(['up'], { env: { DV_CHECK_PORTS: await holdPort() } });
    expect(result.status).toBe(3);
    expect(result.stderr).not.toContain('unexpected error');
    expect(mutating()).toEqual([]);
  });

  it('up relays doctor 2 for a missing docker', () => {
    sandbox = createSandbox({ stubs: { docker: null } });
    expect(sandbox.run(['up']).status).toBe(2);
  });
});

describe.skipIf(isWindows)('up compose behavior', () => {
  it('returns 6 and shows service logs when compose fails', () => {
    sandbox = createSandbox();
    const result = sandbox.run(['up'], { env: { STUB_FAIL_ON: 'up -d --build' } });
    expect(result.status).toBe(6);
    expect(mutating().some((l) => l.startsWith('docker compose logs --tail 50'))).toBe(true);
  });

  it('a second up exits 0 and recreates nothing; the first never force-recreates', () => {
    sandbox = createSandbox();
    expect(sandbox.run(['up']).status).toBe(0);
    expect(sandbox.run(['up']).status).toBe(0);
    expect(mutating().filter((l) => l.includes('--force-recreate'))).toEqual([]);
  });

  it('recreates backend and mock-pay when a master was deleted and the copies changed', () => {
    sandbox = createSandbox();
    const folder = path.join(sandbox.repo, '.secrets', 'backend');
    mkdirSync(folder, { recursive: true });
    writeFileSync(path.join(folder, 'pg_password'), 'old');
    const result = sandbox.run(['up'], { env: { STUB_ROTATE: path.join(folder, 'pg_password') } });
    expect(result.status).toBe(0);
    expect(mutating()).toContain('docker compose up -d --wait --force-recreate --no-deps backend mock-pay');
  });
});
