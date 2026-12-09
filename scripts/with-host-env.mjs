#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hostEnv } from './host-env.mjs';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const [command, ...args] = process.argv.slice(2);

if (command === undefined) {
  process.stderr.write('usage: node scripts/with-host-env.mjs <command> [args...]\n');
  process.exit(2);
}

const child = spawn(command, args, {
  stdio: 'inherit',
  env: { ...process.env, ...hostEnv(repoRoot) },
  shell: process.platform === 'win32',
});
child.on('error', (err) => {
  process.stderr.write(`failed to start ${command}: ${err.message}\n`);
  process.exit(1);
});
child.on('exit', (code, signal) => process.exit(code ?? (signal === null ? 1 : 128)));
