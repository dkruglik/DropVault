import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// REQ-41, `stack` project (Linux CI with Docker): the real script and the real compose stack, fixed ports.
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const script = path.join(repoRoot, 'scripts', 'dropvault.sh');
const run = (args) => spawnSync('bash', [script, ...args], { cwd: repoRoot, encoding: 'utf8', timeout: 900_000 });

describe.skipIf(process.platform !== 'linux')('up and urls against the real stack', () => {
  it('up starts everything healthy and prints the URLs without the password', () => {
    const result = run(['up']);
    expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
    for (const url of ['http://localhost:5173', 'http://localhost:8080', 'http://localhost:8081', 'http://localhost:8025']) {
      expect(result.stdout).toContain(url);
    }
    const password = readFileSync(path.join(repoRoot, '.secrets', 'demo_password'), 'utf8').trim();
    expect(password.length).toBeGreaterThan(8);
    expect(result.stdout + result.stderr).not.toContain(password);
  }, 900_000);

  it('urls --json lists the endpoints and handles and never the password', () => {
    const result = run(['urls', '--json']);
    expect(result.status).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.mailpit).toBe('http://localhost:8025');
    expect(report.handles).toContain('admin');
    const password = readFileSync(path.join(repoRoot, '.secrets', 'demo_password'), 'utf8').trim();
    expect(result.stdout).not.toContain(password);
  });
});
