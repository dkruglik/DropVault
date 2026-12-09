import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const scriptPath = path.join(repoRoot, 'infra', 'secrets-init', 'secrets-init.sh');
const ALPINE = 'alpine:3.25.0@sha256:69447917796609cfd4bc55d0e4989e311549510ca3c5ee4eb768e25dce5f78bc';

const MASTERS = { pg_password: 48, webhook_secret: 48, mockpay_api_key: 48, mockpay_dev_key: 48, cookie_secret: 48, demo_password: 24 };
const CONSUMERS = {
  backend: ['webhook_secret', 'mockpay_api_key', 'cookie_secret', 'pg_password'],
  migrate: ['pg_password', 'demo_password'],
  'mock-pay': ['webhook_secret', 'mockpay_api_key', 'mockpay_dev_key'],
  proof: ['mockpay_dev_key', 'demo_password', 'pg_password'],
  postgres: ['pg_password'],
};

let work;
let secrets;
let ref;

const mode = (p) => statSync(p).mode & 0o777;
const read = (...p) => readFileSync(path.join(secrets, ...p), 'utf8');

/** Runs the real script as root in the pinned alpine image, like the compose service. */
function runInit(extraEnv = {}) {
  const envArgs = Object.entries(extraEnv).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
  execFileSync('docker', [
    'run', '--rm', '-u', 'root', ...envArgs,
    '-v', `${secrets}:/secrets`, '-v', `${ref}:/owner-ref:ro`, '-v', `${scriptPath}:/secrets-init.sh:ro`,
    ALPINE, 'sh', '/secrets-init.sh',
  ], { stdio: 'pipe' });
}

beforeEach(() => {
  // Under the repo (gitignored, always writable): a remote Docker daemon cannot see the host's tmpdir.
  const base = path.join(repoRoot, 'node_modules', '.cache');
  mkdirSync(base, { recursive: true });
  work = mkdtempSync(path.join(base, 'secrets-init-'));
  secrets = path.join(work, 'out');
  ref = path.join(work, 'ref');
  mkdirSync(secrets);
  mkdirSync(ref);
});

afterEach(() => {
  // Files may be owned by another uid (override test); remove them from inside a container.
  execFileSync('docker', ['run', '--rm', '-u', 'root', '-v', `${work}:/w`, ALPINE, 'rm', '-rf', '/w/out'], { stdio: 'pipe' });
  rmSync(work, { recursive: true, force: true });
});

describe('secrets-init.sh (runs in the pinned alpine image as root)', () => {
  it('writes six masters with the right lengths and mode 0600', () => {
    runInit();
    for (const [name, length] of Object.entries(MASTERS)) {
      expect(read(name), name).toHaveLength(length);
      expect(mode(path.join(secrets, name)), name).toBe(0o600);
    }
    expect(read('demo_password')).toMatch(/^[A-Z2-7]+$/);
  });

  it('gives each consumer folder exactly its files, mode 0444, equal to the masters', () => {
    runInit();
    expect(readdirSync(secrets).filter((n) => !(n in MASTERS)).sort()).toEqual(Object.keys(CONSUMERS).sort());
    for (const [consumer, files] of Object.entries(CONSUMERS)) {
      expect(readdirSync(path.join(secrets, consumer)).sort(), consumer).toEqual([...files].sort());
      for (const f of files) {
        expect(mode(path.join(secrets, consumer, f)), `${consumer}/${f}`).toBe(0o444);
        expect(read(consumer, f)).toBe(read(f));
      }
    }
  });

  it('is idempotent and never overwrites a master', () => {
    runInit();
    const before = Object.fromEntries(Object.keys(MASTERS).map((n) => [n, read(n)]));
    runInit();
    for (const n of Object.keys(MASTERS)) expect(read(n)).toBe(before[n]);
  });

  it('regenerates a deleted master and refreshes its copies', () => {
    runInit();
    const old = read('cookie_secret');
    const keep = read('pg_password');
    unlinkSync(path.join(secrets, 'cookie_secret'));
    runInit();
    expect(read('cookie_secret')).not.toBe(old);
    expect(read('backend', 'cookie_secret')).toBe(read('cookie_secret'));
    expect(read('pg_password')).toBe(keep);
  });

});

describe('secrets-init.sh refresh and ownership', () => {
  it('removes a stale file from a consumer folder', () => {
    runInit();
    writeFileSync(path.join(secrets, 'postgres', 'cookie_secret'), 'stale');
    runInit();
    expect(readdirSync(path.join(secrets, 'postgres'))).toEqual(['pg_password']);
  });

  it('chowns everything to the owner of the mounted reference directory', () => {
    runInit();
    const owner = statSync(ref);
    for (const p of [secrets, path.join(secrets, 'pg_password'), path.join(secrets, 'backend', 'cookie_secret')]) {
      expect(existsSync(p)).toBe(true);
      expect([statSync(p).uid, statSync(p).gid], p).toEqual([owner.uid, owner.gid]);
    }
  });

  it('lets DV_UID and DV_GID override the reference owner', () => {
    runInit({ DV_UID: '4242', DV_GID: '4343' });
    for (const p of [secrets, path.join(secrets, 'pg_password'), path.join(secrets, 'postgres', 'pg_password')]) {
      expect([statSync(p).uid, statSync(p).gid], p).toEqual([4242, 4343]);
    }
  });
});
