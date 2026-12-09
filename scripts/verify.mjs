#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

const SHELLCHECK_IMAGE =
  'koalaman/shellcheck:v0.12.0@sha256:58f379f5dc85dd049c9795f66706745f7cf9c8638f5149f4a5b87c0d42de4149';
const GITLEAKS_IMAGE =
  'zricethezav/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f';

const SKIPPED_DIRS = new Set(['node_modules', '.git', '.secrets', 'dist', 'coverage']);

/** Tracked-or-not shell scripts below the repo root, as POSIX paths relative to it. */
export function findShellScripts(root = repoRoot) {
  const found = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIPPED_DIRS.has(entry.name)) walk(full);
      } else if (entry.name.endsWith('.sh')) {
        found.push(path.relative(root, full).split(path.sep).join('/'));
      }
    }
  };
  walk(root);
  return found.sort();
}

const step = (name, command, args, extra = {}) => ({ name, command, args, ...extra });
const FAST_VITEST = ['vitest', 'run', '--project', 'unit', '--project', 'fe', '--project', 'scripts', '--passWithNoTests'];

function shellcheckStep(root) {
  const files = findShellScripts(root);
  const args = ['run', '--rm', '-v', `${root}:/mnt:ro`, '-w', '/mnt', SHELLCHECK_IMAGE, ...files];
  return step('shellcheck', 'docker', args, files.length === 0 ? { skip: 'no .sh files' } : {});
}

function gitleaksStep(root) {
  const args = [
    'run', '--rm', '-v', `${root}:/repo:ro`,
    '-e', 'GIT_CONFIG_COUNT=1', '-e', 'GIT_CONFIG_KEY_0=safe.directory', '-e', 'GIT_CONFIG_VALUE_0=/repo',
    GITLEAKS_IMAGE, 'git', '--no-banner', '--redact', '/repo',
  ];
  return step('gitleaks', 'docker', args);
}

/** The canonical step lists of plan it-1; verify-steps.test.mjs pins them. */
export function steps(mode, root = repoRoot) {
  const lint = step('lint', 'npm', ['run', 'lint']);
  const typecheck = step('typecheck', 'npm', ['run', 'typecheck']);
  if (mode === 'verify-fast-part') {
    return [lint, typecheck, step('vitest', 'npx', FAST_VITEST)];
  }
  if (mode === 'verify') {
    return [
      lint,
      typecheck,
      shellcheckStep(root),
      step('compose-postgres', 'docker', ['compose', 'up', '-d', '--wait', 'postgres']),
      step('vitest', 'npx', [...FAST_VITEST, '--project', 'integration']),
      step('build-frontend', 'npm', ['run', 'build', '-w', 'frontend']),
      gitleaksStep(root),
      step('audit', 'npm', ['audit', '--omit=dev']),
    ];
  }
  throw new Error(`unknown mode: ${mode}`);
}

function runStep(s, root) {
  if (s.skip) return { status: 'skipped', note: s.skip };
  process.stdout.write(`\n==> ${s.name}: ${s.command} ${s.args.join(' ')}\n`);
  const result = spawnSync(s.command, s.args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
  return { status: result.status === 0 ? 'passed' : 'failed' };
}

export function main(mode, root = repoRoot) {
  const results = [];
  for (const s of steps(mode, root)) {
    const outcome = runStep(s, root);
    results.push({ name: s.name, ...outcome });
    if (outcome.status === 'failed') break;
  }
  process.stdout.write(`\n${mode} summary\n`);
  for (const r of results) process.stdout.write(`  ${r.status.padEnd(8)} ${r.name}${r.note ? ` (${r.note})` : ''}\n`);
  return results.every((r) => r.status !== 'failed') ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const mode = process.argv[2];
  if (mode !== 'verify' && mode !== 'verify-fast-part') {
    process.stderr.write('usage: node scripts/verify.mjs <verify-fast-part|verify>\n');
    process.exit(2);
  }
  process.exit(main(mode));
}
