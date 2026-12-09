import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isWindows, repoRoot } from './helpers/run-script.mjs';

const devScript = path.join(repoRoot, 'scripts', 'dev.mjs');
const stubScript = fileURLToPath(new URL('./helpers/dev-stub.mjs', import.meta.url));
const { createRunner } = await import(pathToFileURL(devScript).href);

let work;
let pidFile;
beforeEach(() => {
  work = mkdtempSync(path.join(tmpdir(), 'dv-dev-'));
  pidFile = path.join(work, 'pids.txt');
});
afterEach(() => rmSync(work, { recursive: true, force: true }));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function stubCommands(modes) {
  const commands = [];
  for (const [index, mode] of modes.entries()) {
    const port = await freePort();
    commands.push({ name: `stub${index}`, command: process.execPath, args: [stubScript, String(port), mode, pidFile], healthUrl: `http://127.0.0.1:${port}/` });
  }
  return commands;
}

const pids = () => readFileSync(pidFile, 'utf8').split('\n').filter(Boolean).map(Number);
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
async function expectAllGone(list) {
  for (let i = 0; i < 40 && list.some(alive); i++) await sleep(100);
  expect(list.filter(alive)).toEqual([]);
}

/** Runs scripts/dev.mjs (or a symlink to it) with stub commands; resolves helpers to wait for output and exit. */
function runCli(commands, { env = {}, script = devScript } = {}) {
  const child = spawn(process.execPath, [script], {
    env: { ...process.env, DV_TEST: '1', DV_DEV_COMMANDS_JSON: JSON.stringify(commands), DV_DEV_READY_TIMEOUT_MS: '20000', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  child.stdout.on('data', (d) => (stdout += d));
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  const ready = async () => {
    for (let i = 0; i < 200 && !stdout.includes('DROPVAULT_DEV_READY'); i++) await sleep(100);
    return stdout.includes('DROPVAULT_DEV_READY');
  };
  return { child, exited, ready, output: () => stdout };
}

describe('createRunner', () => {
  it('shutdown ends every child and grandchild (process group or taskkill /T /F)', async () => {
    const runner = createRunner({ commands: await stubCommands(['ok', 'ok']), readyTimeoutMs: 20000, graceMs: 1000 });
    await runner.start();
    const all = pids();
    expect(all).toHaveLength(4);
    await runner.shutdown();
    await expectAllGone(all);
  });

  it('importing the module starts nothing', async () => {
    const result = spawn(process.execPath, ['-e', `import(${JSON.stringify(pathToFileURL(devScript).href)}).then(() => console.log('imported'))`], {
      env: { ...process.env, DV_TEST: '1', DV_DEV_COMMANDS_JSON: JSON.stringify(await stubCommands(['ok'])) },
    });
    const code = await new Promise((resolve) => result.on('exit', resolve));
    expect(code).toBe(0);
    expect(() => readFileSync(pidFile)).toThrow();
  });
});

describe.skipIf(isWindows)('dev.mjs as a program', () => {
  it('prints DROPVAULT_DEV_READY after the health checks, keeps running, and exits 0 on SIGINT with no process left', async () => {
    const cli = runCli(await stubCommands(['ok', 'ok', 'ok']));
    expect(await cli.ready()).toBe(true);
    expect(cli.output()).toContain('http://localhost:5173');
    await sleep(300);
    expect(cli.child.exitCode).toBeNull();
    const all = pids();
    cli.child.kill('SIGINT');
    expect(await cli.exited).toBe(0);
    await expectAllGone(all);
  });

  it('exits 0 on SIGTERM and ends every child', async () => {
    const cli = runCli(await stubCommands(['ok']));
    expect(await cli.ready()).toBe(true);
    const all = pids();
    cli.child.kill('SIGTERM');
    expect(await cli.exited).toBe(0);
    await expectAllGone(all);
  });

  it('exits 0 on SIGHUP (terminal closed) and ends every child', async () => {
    const cli = runCli(await stubCommands(['ok']));
    expect(await cli.ready()).toBe(true);
    const all = pids();
    cli.child.kill('SIGHUP');
    expect(await cli.exited).toBe(0);
    await expectAllGone(all);
  });

  it('falls back to the default deadline for a non-numeric DV_DEV_READY_TIMEOUT_MS', async () => {
    const cli = runCli(await stubCommands(['ok']), { env: { DV_DEV_READY_TIMEOUT_MS: 'abc' } });
    expect(await cli.ready()).toBe(true);
    cli.child.kill('SIGINT');
    expect(await cli.exited).toBe(0);
  });

});

describe.skipIf(isWindows)('dev.mjs failures', () => {
  it('exits 6 after the deadline when a child never becomes healthy, ending children and grandchildren', async () => {
    const cli = runCli(await stubCommands(['ok', 'never']), { env: { DV_DEV_READY_TIMEOUT_MS: '1500' } });
    expect(await cli.exited).toBe(6);
    expect(cli.output()).not.toContain('DROPVAULT_DEV_READY');
    await expectAllGone(pids());
  });

  it('exits 6 and ends the other children when a child crashes', async () => {
    const cli = runCli(await stubCommands(['ok', 'crash']));
    expect(await cli.exited).toBe(6);
    await expectAllGone(pids());
  });

  it('still starts when run through a symlink to scripts/dev.mjs', async () => {
    const link = path.join(work, 'dev-link.mjs');
    symlinkSync(devScript, link);
    const cli = runCli(await stubCommands(['ok']), { script: link });
    expect(await cli.ready()).toBe(true);
    const all = pids();
    cli.child.kill('SIGINT');
    expect(await cli.exited).toBe(0);
    await expectAllGone(all);
  });
});
