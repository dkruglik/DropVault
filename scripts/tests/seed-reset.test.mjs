import { afterEach, describe, expect, it } from 'vitest';
import { createSandbox, isWindows } from './helpers/run-script.mjs';

let sandbox;
afterEach(() => sandbox.cleanup());

const compose = () => sandbox.logLines().filter((l) => l.startsWith('docker compose') && !l.startsWith('docker compose version'));

describe.skipIf(isWindows)('seed and reset', () => {
  it('seed runs db:seed in the migrate container', () => {
    sandbox = createSandbox();
    expect(sandbox.run(['seed']).status).toBe(0);
    expect(compose()).toEqual(['docker compose run --rm migrate npm run db:seed']);
  });

  it('reset runs demo:reset in the migrate container', () => {
    sandbox = createSandbox();
    expect(sandbox.run(['reset']).status).toBe(0);
    expect(compose()).toEqual(['docker compose run --rm migrate npm run demo:reset']);
  });

  it('does the same while a dev session holds the host ports (no session detection, D48)', () => {
    sandbox = createSandbox({ stubs: { ss: '#!/bin/bash\necho "LISTEN 0 1 127.0.0.1:8080 0.0.0.0:* users:((\\"node\\",pid=1,fd=1))"\n' } });
    expect(sandbox.run(['seed']).status).toBe(0);
    expect(compose()).toEqual(['docker compose run --rm migrate npm run db:seed']);
  });

  it('passes a compose failure through as 6', () => {
    sandbox = createSandbox();
    const result = sandbox.run(['seed'], { env: { STUB_FAIL_ON: 'run --rm migrate' } });
    expect(result.status).toBe(6);
    const reset = sandbox.run(['reset'], { env: { STUB_FAIL_ON: 'run --rm migrate' } });
    expect(reset.status).toBe(6);
  });
});
