import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import config from '../../vitest.config.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const SKIPPED_DIRS = new Set(['node_modules', '.git', '.secrets', 'dist', 'coverage', '.claude', '.cursor', '.vibe']);
/** The AIRules kit's own test is gitignored kit tooling, not a project test. */
const KIT_FILES = new Set(['scripts/sync-ai-rules.test.mjs']);
const TEST_FILE = /\.test\.[cm]?[jt]sx?$/;

function listTestFiles(dir = repoRoot) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name)) files.push(...listTestFiles(full));
    } else if (TEST_FILE.test(entry.name)) {
      files.push(path.relative(repoRoot, full).split(path.sep).join('/'));
    }
  }
  return files.filter((f) => !KIT_FILES.has(f)).sort();
}

const projects = config.test.projects.map((p) => p.test);
const matches = (file, project) =>
  project.include.some((g) => path.matchesGlob(file, g)) && !(project.exclude ?? []).some((g) => path.matchesGlob(file, g));

describe('vitest projects', () => {
  it('declares the six projects of the plan', () => {
    expect(projects.map((p) => p.name)).toEqual(['unit', 'fe', 'scripts', 'integration', 'stack', 'proof']);
  });

  it('puts every test file in exactly one project', () => {
    const problems = [];
    for (const file of listTestFiles()) {
      const owners = projects.filter((p) => matches(file, p)).map((p) => p.name);
      if (owners.length !== 1) problems.push(`${file}: ${owners.length === 0 ? 'no project' : owners.join(', ')}`);
    }
    expect(problems).toEqual([]);
  });

  it('integration runs serially with host-env setup and the migrate global setup', () => {
    const integration = projects.find((p) => p.name === 'integration');
    expect(integration.fileParallelism).toBe(false);
    expect(integration.setupFiles).toHaveLength(1);
    expect(integration.globalSetup).toHaveLength(1);
  });

  it('runs the stack project serially and never includes proof tests in the fast projects', () => {
    expect(projects.find((p) => p.name === 'stack').fileParallelism).toBe(false);
    for (const name of ['unit', 'fe', 'scripts', 'integration']) {
      expect(matches('backend/tests/proof/oversell.proof.test.ts', projects.find((p) => p.name === name))).toBe(false);
    }
  });

  it('routes integration files only to the integration project', () => {
    const owners = (f) => projects.filter((p) => matches(f, p)).map((p) => p.name);
    expect(owners('backend/src/modules/inventory/tests/integration/x.test.ts')).toEqual(['integration']);
    expect(owners('backend/prisma/seed.test.ts')).toEqual(['integration']);
    expect(owners('scripts/tests/secrets-init.test.mjs')).toEqual(['stack']);
  });
});
