import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { mockPayEnvSchema } from './config.js';

const ENV_EXAMPLE = fileURLToPath(new URL('../../.env.example', import.meta.url));

function documentedKeys(): Set<string> {
  const keys = new Set<string>();
  for (const line of readFileSync(ENV_EXAMPLE, 'utf8').split('\n')) {
    const m = /^#?\s*([A-Z][A-Z0-9_]*)=/.exec(line);
    if (m?.[1] !== undefined) keys.add(m[1]);
  }
  return keys;
}

describe('.env.example (mock-pay)', () => {
  it('lists every non-secret environment key of the mock-pay config schema', () => {
    const documented = documentedKeys();
    const nonSecret = Object.keys(mockPayEnvSchema.shape).filter((k) => !k.endsWith('_FILE'));
    expect(nonSecret.filter((k) => !documented.has(k))).toEqual([]);
  });
});
