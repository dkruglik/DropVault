import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { steps } from '../verify.mjs';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const readJson = (rel) => JSON.parse(readFileSync(path.join(repoRoot, rel), 'utf8'));
const workflowPath = path.join(repoRoot, '.github', 'workflows', 'verify.yml');

const FAST_VITEST = 'npx vitest run --project unit --project fe --project scripts --passWithNoTests';
const FULL_VITEST = `${FAST_VITEST} --project integration`;
const text = (step) => [step.command, ...step.args].join(' ');

describe('verify.mjs step lists (canonical, plan it-1)', () => {
  it('verify-fast-part = lint, typecheck, the fast vitest run', () => {
    expect(steps('verify-fast-part').map((s) => s.name)).toEqual(['lint', 'typecheck', 'vitest']);
    expect(text(steps('verify-fast-part')[2])).toBe(FAST_VITEST);
  });

  it('verify = lint, typecheck, shellcheck, postgres, combined vitest, frontend build, gitleaks, audit', () => {
    const full = steps('verify');
    expect(full.map((s) => s.name)).toEqual([
      'lint', 'typecheck', 'shellcheck', 'compose-postgres', 'vitest', 'build-frontend', 'gitleaks', 'audit',
    ]);
    expect(text(full[3])).toBe('docker compose up -d --wait postgres');
    expect(text(full[4])).toBe(FULL_VITEST);
    expect(text(full[5])).toBe('npm run build -w frontend');
    expect(text(full[7])).toBe('npm audit --omit=dev');
  });

  it('runs gitleaks and shellcheck as the pinned containers', () => {
    const full = steps('verify');
    expect(text(full[2])).toContain('koalaman/shellcheck:v0.12.0@sha256:');
    expect(text(full[6])).toContain('zricethezav/gitleaks:v8.30.1@sha256:');
    expect(full[2].command).toBe('docker');
  });

  it('rejects an unknown mode', () => {
    expect(() => steps('nope')).toThrow(/unknown mode/);
  });
});

describe('root package.json scripts', () => {
  const scripts = readJson('package.json').scripts;

  it('test is verify-fast-part and the proof script has no passWithNoTests', () => {
    expect(scripts.test).toBe(scripts['verify-fast-part']);
    expect(scripts['test:proof']).toBe('vitest run --project proof');
  });

  it('typecheck runs tsc --noEmit -p for root, backend, mock-pay, shared and frontend', () => {
    const expected = ['.', 'backend', 'mock-pay', 'shared', 'frontend'].map((p) => `tsc --noEmit -p ${p}`);
    expect(scripts.typecheck.split(' && ')).toEqual(expected);
  });

  it('no workspace has a postinstall that builds shared', () => {
    for (const rel of ['package.json', 'backend/package.json', 'mock-pay/package.json', 'shared/package.json', 'frontend/package.json']) {
      expect(readJson(rel).scripts?.postinstall ?? '', rel).not.toMatch(/shared/);
    }
  });

  it('shared is consumed from source', () => {
    expect(readJson('shared/package.json').exports).toEqual({ '.': './src/index.ts' });
  });
});

/** Splits the workflow into jobs: { name: { runs: string[], text: string } }, without a YAML dependency. */
function workflowJobs() {
  const body = readFileSync(workflowPath, 'utf8').split(/^jobs:\s*$/m)[1];
  const jobs = {};
  for (const block of body.split(/^ {2}(?=[\w-]+:\s*$)/m).filter((b) => b.trim() !== '')) {
    const name = block.slice(0, block.indexOf(':'));
    const runs = [...block.matchAll(/^\s*-\s*run:\s*(.+)$/gm)].map((m) => m[1].trim());
    jobs[name] = { runs, text: block };
  }
  return jobs;
}

describe('CI workflow comparison (.github/workflows/verify.yml)', () => {
  const jobs = workflowJobs();

  it('has the ubuntu, windows and macos jobs', () => {
    expect(Object.keys(jobs).sort()).toEqual(['macos', 'ubuntu', 'windows']);
  });

  it('runs the macos job on the Intel image (hosted arm64 macOS queues were not being served)', () => {
    expect(jobs.macos.text).toMatch(/^\s+runs-on: macos-15-intel\s*$/m);
  });

  it('every job checks out the full history', () => {
    for (const [name, job] of Object.entries(jobs)) {
      expect(job.text, name).toMatch(/actions\/checkout@[^\n]+\n\s+with:\n\s+fetch-depth: 0/);
    }
  });

  it('lists the verify steps in order among the ubuntu job steps', () => {
    const { runs } = jobs.ubuntu;
    const verifySteps = steps('verify').map(text);
    const composeStep = verifySteps.find((t) => t.startsWith('docker compose up -d --wait postgres'));
    const at = (prefix) => runs.findIndex((r) => r === prefix || r.startsWith(`${prefix} `));
    const order = [runs.indexOf('npm ci'), at(composeStep), runs.indexOf('npm run verify'), at('npx vitest run --project stack')];
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('runs the fast part on windows and macos, plus the CI-only steps (Pester, PSScriptAnalyzer, bash 3.2 doctor)', () => {
    const ciOnly = /Pester|ScriptAnalyzer|PackageProvider|dropvault\.sh/;
    for (const name of ['windows', 'macos']) {
      expect(jobs[name].runs.filter((r) => !ciOnly.test(r)), name).toEqual(['npm ci', 'npm run verify-fast-part']);
    }
    expect(jobs.windows.text).toContain('Pester -RequiredVersion 6.3.0');
    expect(jobs.windows.text).toContain('PSScriptAnalyzer -RequiredVersion 1.25.0');
    expect(jobs.macos.runs.some((r) => r.includes('/bin/bash scripts/dropvault.sh doctor --json'))).toBe(true);
  });
});

describe('integration globalSetup', () => {
  const setupUrl = pathToFileURL(path.join(repoRoot, 'backend', 'tests', 'setup', 'migrate.ts')).href;

  it('skips cleanly while backend/prisma/migrations does not exist', async () => {
    const { migrateDeploy } = await import(setupUrl);
    const dir = mkdtempSync(path.join(tmpdir(), 'dv-migrate-'));
    const calls = [];
    try {
      expect(migrateDeploy({ backendDir: dir, env: {}, run: (...a) => calls.push(a) })).toBe('skipped');
      expect(calls).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runs prisma migrate deploy with the given env before any test when migrations exist', async () => {
    const { migrateDeploy } = await import(setupUrl);
    const dir = mkdtempSync(path.join(tmpdir(), 'dv-migrate-'));
    mkdirSync(path.join(dir, 'prisma', 'migrations'), { recursive: true });
    const calls = [];
    try {
      const env = { DATABASE_HOST: 'localhost' };
      expect(migrateDeploy({ backendDir: dir, env, run: (...a) => calls.push(a) })).toBe('migrated');
      expect(calls).toHaveLength(1);
      const [cmd, args, options] = calls[0];
      expect([cmd, ...args].join(' ')).toContain('prisma migrate deploy');
      expect(options.cwd).toBe(dir);
      expect(options.env).toMatchObject(env);
      // A shell finds npx on every OS (Windows: EINVAL without one) and takes one string, not an array (DEP0190).
      expect(options.shell).toBe(true);
      expect(args).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('wires the integration project to the host-env setup and the migrate global setup', () => {
    const config = readFileSync(path.join(repoRoot, 'vitest.config.ts'), 'utf8');
    expect(config).toContain('host-env.setup.ts');
    expect(config).toContain('migrate.global-setup.ts');
    expect(existsSync(path.join(repoRoot, 'backend', 'tests', 'setup', 'host-env.setup.ts'))).toBe(true);
  });
});
