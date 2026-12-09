import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  appEnvPart, appPart, dbPart, demoPart, holdPart, mockpayInternalPart, proofPart, seedPart, webOriginPart,
} from './parts.js';

const ENV_EXAMPLE = fileURLToPath(new URL('../../../.env.example', import.meta.url));
const schemaKeys = Object.keys({
  ...appEnvPart, ...dbPart, ...holdPart, ...webOriginPart, ...mockpayInternalPart, ...demoPart, ...seedPart, ...proofPart, ...appPart,
});
/** Secrets are *_FILE paths into .secrets/; .env.example never lists them. */
const nonSecret = schemaKeys.filter((k) => !k.endsWith('_FILE'));

function documentedKeys(): Set<string> {
  const keys = new Set<string>();
  for (const line of readFileSync(ENV_EXAMPLE, 'utf8').split('\n')) {
    const m = /^#?\s*([A-Z][A-Z0-9_]*)=/.exec(line);
    if (m?.[1] !== undefined) keys.add(m[1]);
  }
  return keys;
}

describe('.env.example', () => {
  it('lists every non-secret environment key of the config schema (active or commented out)', () => {
    const documented = documentedKeys();
    expect(nonSecret.filter((k) => !documented.has(k))).toEqual([]);
  });

  it('lists no secret *_FILE path', () => {
    expect([...documentedKeys()].filter((k) => k.endsWith('_FILE'))).toEqual([]);
  });
});
