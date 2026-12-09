import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createSandbox, isWindows, repoRoot } from './helpers/run-script.mjs';

const SS_NODE = `#!/bin/bash\ncat "${path.join(repoRoot, 'scripts', 'tests', 'fixtures', 'ports', 'ss-node.txt')}"\n`;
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

const calls = () => sandbox.logLines().filter((l) => /^(docker compose|npm|node )/.test(l) && !l.startsWith('docker compose version') && l !== 'node --version');

describe.skipIf(isWindows)('dev', () => {
  it('stops web backend mock-pay first, then installs, migrates, seeds and runs the dev runner', () => {
    sandbox = createSandbox();
    expect(sandbox.run(['dev']).status).toBe(0);
    expect(calls()).toEqual([
      'docker compose stop web backend mock-pay',
      'npm ci',
      'docker compose up -d --wait postgres mailpit',
      'node scripts/with-host-env.mjs npm run db:migrate -w backend',
      'node scripts/with-host-env.mjs npm run db:seed -w backend',
      'node scripts/dev.mjs',
    ]);
  });

  it('exits 3 from doctor when a host port is held by another program', async () => {
    sandbox = createSandbox();
    const result = sandbox.run(['dev'], { env: { DV_CHECK_PORTS: await holdPort() } });
    expect(result.status).toBe(3);
    expect(calls()).toEqual([]);
  });

  it('passes a dev runner failure (6) through', () => {
    sandbox = createSandbox({ stubs: { node: '#!/bin/bash\nif [ "$1" = scripts/dev.mjs ]; then exit 6; fi\nif [ "$1" = --version ]; then echo v24.0.0; fi\n' } });
    expect(sandbox.run(['dev']).status).toBe(6);
  });
});

describe.skipIf(isWindows)('proof', () => {
  it('exits 6 with the stack down, or with only postgres healthy', () => {
    sandbox = createSandbox();
    for (const healthy of ['', 'postgres']) {
      const result = sandbox.run(['proof'], { env: { STUB_HEALTHY: healthy } });
      expect(result.status).toBe(6);
      expect(result.stderr).toContain('stack not running, run up');
    }
    expect(calls()).toEqual([]);
  });

  it('runs the proof service and exits 0, or relays a failing run as 1', () => {
    sandbox = createSandbox();
    expect(sandbox.run(['proof']).status).toBe(0);
    expect(calls()).toEqual(['docker compose --profile tools run --rm proof']);
    expect(sandbox.run(['proof'], { env: { STUB_FAIL_ON: 'run --rm proof' } }).status).toBe(1);
  });
});

describe.skipIf(isWindows)('reset --all relaying up', () => {
  const secrets = () => {
    mkdirSync(path.join(sandbox.repo, '.secrets', 'backend'), { recursive: true });
    writeFileSync(path.join(sandbox.repo, '.secrets', 'backend', 'pg_password'), 'x');
  };

  it('relays a doctor 2 from the nested up unmapped', () => {
    sandbox = createSandbox();
    secrets();
    const flag = path.join(sandbox.root, 'down-ran');
    const result = sandbox.run(['reset', '--all', '--yes'], { env: { STUB_AFTER_DOWN: flag, STUB_ENGINE_DOWN_FILE: flag } });
    expect(result.status).toBe(2);
  });

  it('relays 6 from a failing compose up, and 10 from an unexpected error in up', () => {
    sandbox = createSandbox();
    expect(sandbox.run(['reset', '--all', '--yes'], { env: { STUB_FAIL_ON: 'up -d --build' } }).status).toBe(6);
    expect(sandbox.run(['reset', '--all', '--yes'], { env: { DV_TEST_FAIL_IN: 'up' } }).status).toBe(10);
  });

  it('exits 3 with the node hint, running neither down nor the .secrets/ deletion', async () => {
    sandbox = createSandbox({ stubs: { ss: SS_NODE } });
    secrets();
    const result = sandbox.run(['reset', '--all', '--yes'], { env: { DV_CHECK_PORTS: await holdPort(), DV_PORT_OWNER_TOOL: 'ss' } });
    expect(result.status).toBe(3);
    expect(result.stdout).toContain('node');
    expect(result.stdout).toContain('Ctrl+C');
    expect(existsSync(path.join(sandbox.repo, '.secrets', 'backend', 'pg_password'))).toBe(true);
    expect(calls()).toEqual([]);
  });
});

describe.skipIf(isWindows)('node on a port, and down', () => {
  it('up and dev exit 3 and print the dev-session hint', async () => {
    sandbox = createSandbox({ stubs: { ss: SS_NODE } });
    for (const name of ['up', 'dev']) {
      const result = sandbox.run([name], { env: { DV_CHECK_PORTS: await holdPort(), DV_PORT_OWNER_TOOL: 'ss' } });
      expect(result.status, name).toBe(3);
      expect(result.stdout).toContain('stop it with Ctrl+C in its terminal');
    }
  });

  it('down runs only docker compose down, and --volumes adds the flag', () => {
    sandbox = createSandbox();
    expect(sandbox.run(['down']).status).toBe(0);
    expect(calls()).toEqual(['docker compose down']);
    expect(sandbox.run(['down', '--volumes']).status).toBe(0);
    expect(calls()).toEqual(['docker compose down', 'docker compose down --volumes']);
  });
});
