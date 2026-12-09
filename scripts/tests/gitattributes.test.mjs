import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const rules = readFileSync(path.join(repoRoot, '.gitattributes'), 'utf8')
  .split(/\r?\n/)
  .map((l) => l.trim().split(/\s+/))
  .filter((p) => p[0] && !p[0].startsWith('#'));

const attrsOf = (pattern) => rules.filter(([p]) => p === pattern).flatMap(([, ...a]) => a);

describe('.gitattributes', () => {
  it('keeps the global LF normalisation', () => {
    expect(attrsOf('*')).toEqual(expect.arrayContaining(['text=auto', 'eol=lf']));
  });

  it.each(['*.sh', 'Caddyfile', 'Dockerfile'])('forces eol=lf for %s', (pattern) => {
    expect(attrsOf(pattern)).toContain('eol=lf');
  });
});
