#!/usr/bin/env node
// Dev runner (plan D48): starts backend, mock-pay and Vite on the host, waits until all three answer,
// prints DROPVAULT_DEV_READY and keeps running until Ctrl+C. No dependency, no pid files, no IPC.
import { spawn, spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostEnv } from './host-env.mjs';

const isWindows = process.platform === 'win32';
const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const DEFAULT_READY_TIMEOUT_MS = 120_000;
const KILL_GRACE_MS = 5000;
const EXIT_STACK_FAILED = 6;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function groupAlive(pid) {
  try {
    process.kill(-pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Ends one child's whole process tree: taskkill /T /F on Windows, its own process group elsewhere. */
async function killTree(child, graceMs) {
  const pid = child.pid;
  if (pid === undefined) return;
  if (isWindows) {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  const signal = (name) => {
    try {
      process.kill(-pid, name);
    } catch {
      // the group is already gone
    }
  };
  signal('SIGTERM');
  const deadline = Date.now() + graceMs;
  while (groupAlive(pid) && Date.now() < deadline) await sleep(50);
  if (groupAlive(pid)) signal('SIGKILL');
}

async function isHealthy(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(1000) });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * @typedef {{ name: string, command: string, args: string[], cwd?: string, env?: Record<string, string>, healthUrl: string }} DevCommand
 * @param {{ commands: DevCommand[], readyTimeoutMs?: number, graceMs?: number, env?: Record<string, string> }} options
 */
export function createRunner({ commands, readyTimeoutMs = DEFAULT_READY_TIMEOUT_MS, graceMs = KILL_GRACE_MS, env = {} }) {
  const children = [];
  let stopping = false;
  let shutdownPromise = null;
  let onCrash = () => {};
  const crashed = new Promise((_, reject) => {
    onCrash = reject;
  });
  crashed.catch(() => {});

  const spawnOne = (spec) => {
    const child = spawn(spec.command, spec.args, {
      cwd: spec.cwd ?? repoRoot,
      env: { ...process.env, ...env, ...spec.env },
      detached: !isWindows,
      stdio: ['ignore', 'inherit', 'inherit'],
      windowsHide: true,
    });
    child.on('error', (err) => onCrash(new Error(`${spec.name} failed to start: ${err.message}`)));
    child.on('exit', (code, sig) => {
      if (!stopping) onCrash(new Error(`${spec.name} exited (${code ?? sig})`));
    });
    children.push(child);
  };

  const waitHealthy = async (spec, deadline) => {
    while (Date.now() < deadline) {
      if (await isHealthy(spec.healthUrl)) return;
      await sleep(250);
    }
    throw new Error(`${spec.name} did not answer ${spec.healthUrl} within ${readyTimeoutMs} ms`);
  };

  return {
    children,
    crashed,
    /** Starts every command and resolves when all health URLs answer; rejects on a crash or the deadline. */
    start() {
      for (const spec of commands) spawnOne(spec);
      const deadline = Date.now() + readyTimeoutMs;
      return Promise.race([Promise.all(commands.map((spec) => waitHealthy(spec, deadline))), crashed]);
    },
    /** Ends exactly the children this runner started. */
    shutdown() {
      stopping = true;
      shutdownPromise ??= Promise.all(children.map((child) => killTree(child, graceMs))).then(() => undefined);
      return shutdownPromise;
    },
  };
}

/** The three host processes, started through node on the tool's JS entry (never npm wrappers). */
export function defaultCommands(root = repoRoot) {
  const bin = (...p) => path.join(root, 'node_modules', ...p);
  const tsx = (pkg, extra) => ({
    command: process.execPath,
    args: [bin('tsx', 'dist', 'cli.mjs'), 'watch', 'src/server.ts'],
    cwd: path.join(root, pkg),
    env: extra,
  });
  // MOCKPAY_PUBLIC_URL is read only by mock-pay (pay-page Origin check); the backend ignores it.
  const common = { APP_ENV: 'local', WEB_ORIGIN: 'http://localhost:5173', MOCKPAY_PUBLIC_URL: 'http://localhost:8081' };
  return [
    { name: 'backend', ...tsx('backend', { ...common, PORT: '8080', HOLD_MINUTES: process.env.HOLD_MINUTES ?? '7', EMAIL_PROVIDER: 'mailpit' }), healthUrl: 'http://localhost:8080/healthz' },
    { name: 'mock-pay', ...tsx('mock-pay', { ...common, PORT: '8081', DEV_CONTROLS: 'true' }), healthUrl: 'http://localhost:8081/healthz' },
    {
      name: 'web',
      command: process.execPath,
      args: [bin('vite', 'bin', 'vite.js'), '--host', '127.0.0.1', '--port', '5173', '--strictPort'],
      cwd: path.join(root, 'frontend'),
      env: {},
      healthUrl: 'http://localhost:5173/',
    },
  ];
}

const READY_TEXT = [
  'DROPVAULT_DEV_READY',
  'Frontend     http://localhost:5173',
  'Backend API  http://localhost:8080 (health: http://localhost:8080/healthz)',
  'Mock pay     http://localhost:8081',
  'Mailpit      http://localhost:8025',
  'Stop with Ctrl+C. For the password run: bash scripts/dropvault.sh urls',
].join('\n');

function commandsFromEnv() {
  // Test hook, honoured only with DV_TEST=1 so a stale variable in a user's shell changes nothing.
  if (process.env.DV_TEST === '1' && process.env.DV_DEV_COMMANDS_JSON) return JSON.parse(process.env.DV_DEV_COMMANDS_JSON);
  return defaultCommands();
}

export async function main() {
  const requested = Number(process.env.DV_DEV_READY_TIMEOUT_MS);
  const readyTimeoutMs = Number.isFinite(requested) && requested > 0 ? requested : DEFAULT_READY_TIMEOUT_MS;
  const runner = createRunner({ commands: commandsFromEnv(), readyTimeoutMs, env: hostEnv(repoRoot) });
  const stop = async (code) => {
    await runner.shutdown();
    process.exit(code);
  };
  process.on('SIGINT', () => void stop(0));
  if (!isWindows) for (const signal of ['SIGTERM', 'SIGHUP']) process.on(signal, () => void stop(0));
  try {
    await runner.start();
  } catch (err) {
    process.stderr.write(`dev: ${err.message}\n`);
    await stop(EXIT_STACK_FAILED);
    return;
  }
  process.stdout.write(`${READY_TEXT}\n`);
  try {
    await runner.crashed;
  } catch (err) {
    process.stderr.write(`dev: ${err.message}\n`);
    await stop(EXIT_STACK_FAILED);
  }
}

const realPath = (p) => (isWindows ? realpathSync(p).toLowerCase() : realpathSync(p));
if (process.argv[1] && realPath(process.argv[1]) === realPath(fileURLToPath(import.meta.url))) {
  await main();
}
