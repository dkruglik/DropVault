import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const checker = path.join(repoRoot, 'scripts', 'check-cut.mjs');
const fixtures = path.join(repoRoot, 'scripts', 'tests', 'fixtures', 'cut');

const run = (script, args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

describe('check-cut with --root (no exclusions)', () => {
  it('reports the one dev mode line of a fixture tree and exits 1', () => {
    const result = run(checker, ['--root', path.join(fixtures, 'hit')]);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('README.md:3:');
    expect(result.stdout).toContain('1 hit(s)');
  });

  it('accepts the same line when it carries the cut-note marker', () => {
    const result = run(checker, ['--root', path.join(fixtures, 'noted')]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('0 hit(s)');
  });

  it('needs a value after --root', () => {
    expect(run(checker, ['--root']).status).toBe(2);
  });
});

describe('check-cut without --root (repo copy)', () => {
  let copy;
  afterEach(() => rmSync(copy, { recursive: true, force: true }));

  const write = (rel, text) => {
    mkdirSync(path.dirname(path.join(copy, rel)), { recursive: true });
    writeFileSync(path.join(copy, rel), text);
  };

  it('ignores hits in the checker, its test and the fixtures', () => {
    copy = mkdtempSync(path.join(tmpdir(), 'dv-cut-'));
    mkdirSync(path.join(copy, 'scripts'));
    copyFileSync(checker, path.join(copy, 'scripts', 'check-cut.mjs'));
    write('scripts/tests/check-cut.test.mjs', "const a = 'dev mode';\n");
    write('scripts/tests/fixtures/cut/hit/README.md', 'dev mode\n');
    write('README.md', 'Docker only.\n');
    const result = run(path.join(copy, 'scripts', 'check-cut.mjs'), []);
    expect(result.stdout).toContain('0 hit(s)');
    expect(result.status).toBe(0);
  });

  it('reports a hit in any other file', () => {
    copy = mkdtempSync(path.join(tmpdir(), 'dv-cut-'));
    mkdirSync(path.join(copy, 'scripts'));
    copyFileSync(checker, path.join(copy, 'scripts', 'check-cut.mjs'));
    write('README.md', 'See the dev mode section.\n');
    const result = run(path.join(copy, 'scripts', 'check-cut.mjs'), []);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('README.md:1:');
  });
});
