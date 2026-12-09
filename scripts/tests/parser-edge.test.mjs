import { afterEach, describe, expect, it } from 'vitest';
import { createSandbox, isWindows, LOGGING_STUB } from './helpers/run-script.mjs';

let sandbox;
afterEach(() => sandbox?.cleanup());

describe.skipIf(isWindows)('parser edge cases (9)', () => {
  it('treats a following --flag as a missing value', () => {
    sandbox = createSandbox();
    const result = sandbox.run(['install-prereqs', '--item', '--yes']);
    expect(result.status).toBe(9);
    expect(sandbox.logLines()).toEqual([]);
  });

  it('rejects a non-numeric or out-of-range DV_PG_PORT', () => {
    sandbox = createSandbox();
    for (const value of ['abc', '0', '70000']) {
      const result = sandbox.run(['doctor'], { env: { DV_PG_PORT: value } });
      expect(result.status, value).toBe(9);
      expect(result.stderr).toContain('DV_PG_PORT: bad value');
    }
    expect(sandbox.logLines()).toEqual([]);
  });

  it('rejects --os for another host without --dry-run, outside test mode', () => {
    sandbox = createSandbox();
    expect(sandbox.run(['install-prereqs', '--os=windows', '--item', 'git', '--yes'], { testMode: false }).status).toBe(9);
    expect(sandbox.run(['install-prereqs', '--os=windows', '--dry-run'], { testMode: false }).status).toBe(0);
  });
});

describe.skipIf(isWindows)('install commands do not swallow the command list', () => {
  it('runs every line even when a command reads stdin', () => {
    sandbox = createSandbox({ stubs: { sudo: '#!/bin/bash\ncat > /dev/null\necho "sudo $*" >> "$DV_STUB_LOG"\n' } });
    const result = sandbox.run(['install-prereqs', '--item', 'docker', '--yes', '--os=linux-debian'], { input: 'ignored\n' });
    expect(result.status).toBe(4);
    expect(sandbox.logLines().filter((l) => l.startsWith('sudo'))).toContain('sudo usermod -aG docker ');
  });
});

describe.skipIf(isWindows)('fnm failure in dev', () => {
  it('reports a failing fnm use as a stack failure (6)', () => {
    sandbox = createSandbox({ stubs: { fnm: '#!/bin/bash\nif [ "$1" = use ]; then exit 1; fi\n', npm: LOGGING_STUB } });
    expect(sandbox.run(['dev']).status).toBe(6);
    expect(sandbox.logLines().some((l) => l.startsWith('npm'))).toBe(false);
  });
});
