import net from 'node:net';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createSandbox, isWindows, repoRoot } from './helpers/run-script.mjs';

const fixture = (name) => path.join(repoRoot, 'scripts', 'tests', 'fixtures', 'ports', name);
const catStub = (name) => `#!/bin/bash\ncat "${fixture(name)}"\n`;

let sandbox;
const listeners = [];

/** Opens a listener on port 0 and returns the assigned port, so tests never touch the fixed ports. */
async function holdPort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  listeners.push(server);
  return server.address().port;
}

afterEach(async () => {
  sandbox?.cleanup();
  await Promise.all(listeners.splice(0).map((s) => new Promise((resolve) => s.close(resolve))));
});

const json = (result) => JSON.parse(result.stdout);
const item = (report, id) => report.items.find((i) => i.id === id);

describe.skipIf(isWindows)('doctor usage errors', () => {
  beforeEach(() => {
    sandbox = createSandbox();
  });

  it('exits 9 for a bad DV_CHECK_PORTS with DV_TEST=1, before any stub is called', () => {
    const result = sandbox.run(['doctor'], { env: { DV_CHECK_PORTS: 'abc' } });
    expect(result.status).toBe(9);
    expect(result.stderr).toContain('DV_CHECK_PORTS: bad value abc');
    expect(sandbox.logLines()).toEqual([]);
  });

  it('ignores DV_CHECK_PORTS without DV_TEST and probes the fixed ports', () => {
    const result = sandbox.run(['doctor', '--json'], { env: { DV_CHECK_PORTS: 'abc' }, testMode: false });
    expect(json(result).ports.map((p) => p.port)).toEqual([5173, 8080, 8081, 8025, 5432]);
  });

  it('exits 9 for an unknown flag and for a bad mode', () => {
    expect(sandbox.run(['doctor', '--nope']).status).toBe(9);
    expect(sandbox.run(['doctor', '--mode', 'bad']).status).toBe(9);
    expect(sandbox.logLines()).toEqual([]);
  });
});

describe.skipIf(isWindows)('doctor items and exit codes', () => {
  it('reports a missing prerequisite and a busy port per item and exits 2 (2 wins over 3)', async () => {
    sandbox = createSandbox({ stubs: { git: null } });
    const port = await holdPort();
    const result = sandbox.run(['doctor', '--json'], { env: { DV_CHECK_PORTS: String(port) } });
    const report = json(result);
    expect(result.status).toBe(2);
    expect(item(report, 'git')).toMatchObject({ status: 'fail', installable: true });
    expect(item(report, 'docker')).toMatchObject({ status: 'ok' });
    expect(report.ports[0]).toMatchObject({ port, status: 'fail' });
  });

  it('reports a missing Docker CLI as "docker: missing" with the install command', () => {
    sandbox = createSandbox({ stubs: { docker: null } });
    const result = sandbox.run(['doctor']);
    expect(result.status).toBe(2);
    expect(result.stdout).toContain('docker: missing');
    expect(result.stdout).toContain('fix:');
  });

  it('treats an engine older than 25 and a stopped engine as missing items', () => {
    sandbox = createSandbox();
    const old = json(sandbox.run(['doctor', '--json'], { env: { STUB_ENGINE_VERSION: '24.0.7' } }));
    expect(item(old, 'docker-engine').status).toBe('fail');
    const down = json(sandbox.run(['doctor', '--json'], { env: { STUB_ENGINE_DOWN: '1' } }));
    expect(item(down, 'docker-engine').detail).toBe('engine not running');
    expect(item(down, 'docker-engine').command).toContain(process.platform === 'darwin' ? 'open -a Docker' : 'systemctl start docker');
  });

  it('checks Node 24 only in dev mode', () => {
    sandbox = createSandbox({ stubs: { node: null } });
    expect(item(json(sandbox.run(['doctor', '--json'])), 'node')).toBeUndefined();
    const dev = sandbox.run(['doctor', '--json', '--mode', 'dev']);
    expect(dev.status).toBe(2);
    expect(item(json(dev), 'node').status).toBe('fail');
  });
});

describe.skipIf(isWindows)('doctor port owners', () => {
  const ownerCase = async (stubs, env, extra = {}) => {
    sandbox = createSandbox({ stubs });
    const port = await holdPort();
    const result = sandbox.run(['doctor', '--json', ...(extra.args ?? [])], { env: { DV_CHECK_PORTS: String(port), ...env } });
    return { result, detail: json(result).ports[0].detail };
  };

  it('calls a port held by this compose project OK (exit 0)', async () => {
    sandbox = createSandbox();
    const port = await holdPort();
    const result = sandbox.run(['doctor', '--json'], { env: { DV_CHECK_PORTS: String(port), STUB_OWN_PORTS: `127.0.0.1:${port}->8080/tcp` } });
    expect(result.status).toBe(0);
    expect(json(result).ports[0].detail).toBe('in use by dropvault (OK)');
    expect(sandbox.logLines()).toContain('docker ps --filter label=com.docker.compose.project=dropvault --format {{.Ports}}');
  });

  it('names the owner from recorded lsof output (macOS)', async () => {
    const { result, detail } = await ownerCase({ lsof: catStub('lsof-node.txt') }, { DV_PORT_OWNER_TOOL: 'lsof' });
    expect(result.status).toBe(3);
    expect(detail).toContain('in use by node (pid 4242)');
    expect(detail).toContain('Ctrl+C');
  });

  it('names the owner from recorded ss output, IPv4 and IPv6 (Linux)', async () => {
    for (const name of ['ss-node.txt', 'ss-v6.txt']) {
      const { result, detail } = await ownerCase({ ss: catStub(name) }, { DV_PORT_OWNER_TOOL: 'ss' });
      expect(result.status).toBe(3);
      expect(detail).toContain('in use by node (pid 4242)');
    }
  });

  it('says "owner unknown" for an ss line without a process, empty lsof, and no tool at all', async () => {
    const cases = [
      [{ ss: catStub('ss-noproc.txt') }, { DV_PORT_OWNER_TOOL: 'ss' }],
      [{ lsof: catStub('lsof-empty.txt') }, { DV_PORT_OWNER_TOOL: 'lsof' }],
      [{}, {}],
    ];
    for (const [stubs, env] of cases) {
      const { result, detail } = await ownerCase(stubs, env);
      expect(result.status).toBe(3);
      expect(detail).toContain('owner unknown');
    }
  });

  it('uses the same owner message in docker and dev mode', async () => {
    for (const mode of ['docker', 'dev']) {
      const { result, detail } = await ownerCase({ ss: catStub('ss-node.txt') }, { DV_PORT_OWNER_TOOL: 'ss' }, { args: ['--mode', mode] });
      expect(result.status).toBe(3);
      expect(detail).toContain('stop it with Ctrl+C');
    }
  });
});
