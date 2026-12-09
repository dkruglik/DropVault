import { afterEach, describe, expect, it } from 'vitest';
import { createSandbox, isWindows, LOGGING_STUB } from './helpers/run-script.mjs';

const SUDO = '#!/bin/bash\necho "sudo $*" >> "$DV_STUB_LOG"\nif [ "$1" = -n ] && [ -n "${STUB_SUDO_N_FAILS:-}" ]; then exit 1; fi\nexit "${STUB_EXIT:-0}"\n';
const LOW_DISK = '#!/bin/bash\necho "Filesystem 1024-blocks Used Available Capacity Mounted on"\necho "x 10 9 1000 99% /"\n';

let sandbox;
afterEach(() => sandbox?.cleanup());

const make = (stubs = {}) => {
  sandbox = createSandbox({ stubs: { brew: LOGGING_STUB, open: LOGGING_STUB, sudo: SUDO, ...stubs } });
  return sandbox;
};
const tools = () => sandbox.logLines().filter((l) => /^(brew|sudo|open)/.test(l));

describe.skipIf(isWindows)('install-prereqs --dry-run', () => {
  const expected = {
    windows: ['winget install -e --id Git.Git', 'wsl --install', 'winget install -e --id Docker.DockerDesktop', 'winget upgrade -e --id Docker.DockerDesktop', 'winget install -e --id Schniz.fnm'],
    macos: ['brew install git', 'brew install --cask docker', 'open -a Docker', 'brew upgrade --cask docker', 'brew install fnm'],
    'linux-debian': ['sudo apt-get install -y git', 'sudo apt-get install -y docker-compose-plugin', 'sudo usermod -aG docker "$USER"', 'curl -fsSL https://fnm.vercel.app/install | bash'],
    'linux-fedora': ['sudo dnf install -y git', 'sudo dnf install -y docker-compose-plugin', 'sudo systemctl enable --now docker', 'fnm install'],
  };

  for (const [os, commands] of Object.entries(expected)) {
    it(`prints the exact commands for ${os} and runs nothing`, () => {
      make();
      const result = sandbox.run(['install-prereqs', '--dry-run', `--os=${os}`]);
      expect(result.status).toBe(0);
      for (const command of commands) expect(result.stdout).toContain(command);
      expect(sandbox.logLines()).toEqual([]);
    });
  }
});

describe.skipIf(isWindows)('install-prereqs confirmation', () => {
  it('runs nothing and exits 5 when the answer is n', () => {
    make();
    const result = sandbox.run(['install-prereqs', '--item', 'git', '--os=macos'], { env: { DV_TEST_TTY: '1' }, input: 'n\n' });
    expect(result.status).toBe(5);
    expect(result.stdout).toContain('brew install git');
    expect(tools()).toEqual([]);
  });

  it('runs the command when the answer is y', () => {
    make();
    expect(sandbox.run(['install-prereqs', '--item', 'git', '--os=macos'], { env: { DV_TEST_TTY: '1' }, input: 'y\n' }).status).toBe(0);
    expect(tools()).toEqual(['brew install git']);
  });

  it('exits 5 without reading stdin when there is no terminal and no --yes', () => {
    make();
    const result = sandbox.run(['install-prereqs', '--item', 'git', '--os=macos'], { input: 'y\n' });
    expect(result.status).toBe(5);
    expect(tools()).toEqual([]);
  });

  it('--item git --yes runs only that item', () => {
    make();
    expect(sandbox.run(['install-prereqs', '--item', 'git', '--yes', '--os=macos']).status).toBe(0);
    expect(tools()).toEqual(['brew install git']);
  });

  it('exits 2 when an install command fails and shows which one', () => {
    make({ brew: '#!/bin/bash\necho "brew $*" >> "$DV_STUB_LOG"\nexit 1\n' });
    const result = sandbox.run(['install-prereqs', '--item', 'git', '--yes', '--os=macos']);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('command failed: brew install git');
  });
});

describe.skipIf(isWindows)('install-prereqs elevation', () => {
  const args = ['install-prereqs', '--item', 'git', '--yes', '--os=linux-debian'];

  it('prints the command and exits 7 when sudo -n fails and there is no terminal', () => {
    make();
    const result = sandbox.run(args, { env: { STUB_SUDO_N_FAILS: '1' } });
    expect(result.status).toBe(7);
    expect(result.stdout).toContain('sudo apt-get install -y git');
    expect(tools()).toEqual(['sudo -n true']);
  });

  it('runs the sudo command when sudo -n works without a terminal', () => {
    make();
    expect(sandbox.run(args).status).toBe(0);
    expect(tools()).toEqual(['sudo -n true', 'sudo apt-get install -y git']);
  });

  it('calls sudo directly (so it can prompt) on a terminal', () => {
    make();
    expect(sandbox.run(args, { env: { DV_TEST_TTY: '1', STUB_SUDO_N_FAILS: '1' } }).status).toBe(0);
    expect(tools()).toEqual(['sudo apt-get install -y git']);
  });
});

describe.skipIf(isWindows)('install-prereqs report-only and user-action items', () => {
  it('exits 8 for --item disk and --item nope and runs nothing', () => {
    make();
    for (const name of ['disk', 'nope']) {
      expect(sandbox.run(['install-prereqs', '--item', name, '--yes']).status).toBe(8);
    }
    expect(sandbox.logLines()).toEqual([]);
  });

  it('exits 8 without --item when only low disk space is missing', () => {
    make({ df: LOW_DISK });
    expect(sandbox.run(['install-prereqs', '--yes']).status).toBe(8);
  });

  it('prints the start command, not an install, for a stopped engine', () => {
    make();
    const result = sandbox.run(['install-prereqs', '--item', 'docker-engine', '--yes', '--os=linux-debian'], { env: { STUB_ENGINE_DOWN: '1' } });
    expect(result.stdout).toContain('sudo systemctl start docker');
    expect(result.stdout).not.toContain('apt-get');
    expect(result.status).toBe(4);
  });

  it('exits 4 when the macOS engine does not answer after open -a Docker', () => {
    make();
    const result = sandbox.run(['install-prereqs', '--item', 'docker-engine', '--yes', '--os=macos'], { env: { STUB_ENGINE_DOWN: '1' } });
    expect(result.status).toBe(4);
    expect(tools()).toEqual(['open -a Docker']);
  });

  it('exits 4 after the Linux Docker install (re-login needed)', () => {
    make();
    const result = sandbox.run(['install-prereqs', '--item', 'docker', '--yes', '--os=linux-debian']);
    expect(result.status).toBe(4);
    expect(tools()).toContain('sudo usermod -aG docker ');
  });
});
