import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const read = (name) => readFileSync(path.join(repoRoot, 'scripts', name), 'utf8');
const sh = read('dropvault.sh');
const ps1 = read('dropvault.ps1');

const words = (text) => text.trim().split(/\s+/).filter(Boolean);

function exitCodes(source, pattern) {
  return Object.fromEntries([...source.matchAll(pattern)].map((m) => [m[1], Number(m[2])]));
}

function table(source, pattern) {
  return Object.fromEntries([...source.matchAll(pattern)].map((m) => [m[1], words(m[2])]));
}

const SH = {
  codes: /^EXIT_([A-Z_]+)=(\d+)$/gm,
  flags: /^FLAGS_(\w+)="([^"]*)"$/gm,
  one: (name) => new RegExp(`^${name}="([^"]*)"$`, 'm'),
};
const PS = {
  codes: /^\$EXIT_([A-Z_]+) = (\d+)$/gm,
  flags: /^\$FLAGS_(\w+) = '([^']*)'$/gm,
  one: (name) => new RegExp(`^\\$${name} = '([^']*)'$`, 'm'),
};

describe('exit-code constants', () => {
  const expected = {
    OK: 0, PROOF_FAILED: 1, MISSING_PREREQ: 2, PORT_CONFLICT: 3, USER_ACTION: 4, DECLINED: 5,
    STACK_FAILED: 6, ELEVATION_NEEDED: 7, NOTHING_INSTALLABLE: 8, USAGE: 9, UNEXPECTED: 10,
  };

  it('are named and numbered identically in both scripts, as the plan lists them', () => {
    expect(exitCodes(sh, SH.codes)).toEqual(expected);
    expect(exitCodes(ps1, PS.codes)).toEqual(expected);
  });
});

describe('subcommand table', () => {
  const subcommands = ['doctor', 'install-prereqs', 'up', 'dev', 'seed', 'reset', 'urls', 'proof', 'logs', 'down'];

  it('declares the same subcommands in the same order', () => {
    expect(words(sh.match(SH.one('SUBCOMMANDS'))[1])).toEqual(subcommands);
    expect(words(ps1.match(PS.one('SUBCOMMANDS'))[1])).toEqual(subcommands);
  });

  it('declares the same flags per subcommand', () => {
    const fromSh = table(sh, SH.flags);
    expect(fromSh).toEqual(table(ps1, PS.flags));
    expect(Object.keys(fromSh).sort()).toEqual(subcommands.map((s) => s.replaceAll('-', '_')).sort());
    expect(fromSh.install_prereqs).toEqual(['--item', '--yes', '--dry-run', '--os']);
    expect(fromSh.reset).toEqual(['--all', '--yes']);
  });

  it('declares the same value flags', () => {
    expect(words(sh.match(SH.one('VALUE_FLAGS'))[1])).toEqual(words(ps1.match(PS.one('VALUE_FLAGS'))[1]));
  });

  it('prints the subcommands in the usage text of both scripts', () => {
    for (const source of [sh, ps1]) {
      for (const name of ['doctor', 'install-prereqs', 'urls', 'proof', 'logs', 'down']) expect(source).toContain(name);
    }
  });
});

describe('shared contract', () => {
  it('lists the same demo handles and the same item ids', () => {
    expect(words(sh.match(SH.one('HANDLES'))[1])).toEqual(words(ps1.match(PS.one('HANDLES'))[1]));
    expect(words(sh.match(SH.one('INSTALLABLE_IDS'))[1])).toEqual(words(ps1.match(PS.one('INSTALLABLE_IDS'))[1]));
  });

  it('uses the same test-only environment hooks', () => {
    for (const hook of ['DV_TEST', 'DV_TEST_FAIL_IN', 'DV_CHECK_PORTS', 'DV_TEST_TTY', 'DV_PG_PORT']) {
      expect(sh, hook).toContain(hook);
      expect(ps1, hook).toContain(hook);
    }
  });

  it('keeps the unexpected-error contract: ERR trap in bash, try/catch in PowerShell', () => {
    expect(sh).toContain('set -Eeo pipefail');
    expect(sh).toMatch(/trap '.*' ERR/);
    expect(sh).not.toMatch(/^set .*-u/m);
    expect(ps1).toContain('Set-StrictMode -Version 3.0');
    expect(ps1).toContain("$ErrorActionPreference = 'Stop'");
    expect(ps1).toContain("if ($MyInvocation.InvocationName -ne '.') { exit (Invoke-Main $args) }");
  });
});
