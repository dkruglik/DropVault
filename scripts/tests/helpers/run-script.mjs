import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
export const isWindows = process.platform === 'win32';

/** Core tools the scripts need, linked into the fake PATH so nothing else (docker, git, ss...) leaks in. */
const CORE_TOOLS = [
  'bash', 'sh', 'sed', 'grep', 'awk', 'uname', 'df', 'cat', 'tr', 'dirname', 'basename', 'mkdir', 'rm',
  'head', 'tail', 'cut', 'sort', 'wc', 'date', 'env', 'id', 'cksum', 'tee', 'chmod', 'ls', 'mv', 'cp', 'touch',
];

const DEFAULT_DOCKER = String.raw`#!/bin/bash
echo "docker $*" >> "$DV_STUB_LOG"
args="$*"
if [ -n "\${STUB_ENGINE_DOWN_FILE:-}" ] && [ -e "$STUB_ENGINE_DOWN_FILE" ]; then STUB_ENGINE_DOWN=1; fi
case "$args" in
  "version --format {{.Server.Version}}") if [ "\${STUB_ENGINE_DOWN:-}" = 1 ]; then exit 1; fi; echo "\${STUB_ENGINE_VERSION:-27.0.1}"; exit 0 ;;
  "compose version --short") echo "\${STUB_COMPOSE_VERSION:-2.29.1}"; exit 0 ;;
  "info") if [ "\${STUB_ENGINE_DOWN:-}" = 1 ]; then exit 1; fi; exit 0 ;;
  "ps --filter label=com.docker.compose.project=dropvault --format {{.Ports}}") echo "\${STUB_OWN_PORTS:-}"; exit 0 ;;
  "ps --filter label=com.docker.compose.project=dropvault --filter label=com.docker.compose.service="*)
    svc=\${args#*service=}; svc=\${svc%% *}
    case ",\${STUB_HEALTHY-backend,mock-pay}," in *",$svc,"*) echo "dropvault-$svc-1" ;; esac
    exit 0 ;;
esac
if [ -n "\${STUB_FAIL_ON:-}" ] && [[ "$args" == *"$STUB_FAIL_ON"* ]]; then echo "stub failure" >&2; exit "\${STUB_FAIL_CODE:-1}"; fi
if [ -n "\${STUB_ROTATE:-}" ] && [ "$args" = "compose up -d --build --wait" ]; then echo changed > "$STUB_ROTATE"; fi
if [ -n "\${STUB_ENGINE_DOWN_FILE:-}" ] && [ -e "$STUB_ENGINE_DOWN_FILE" ]; then exit 1; fi
if [ -n "\${STUB_AFTER_DOWN:-}" ] && [[ "$args" == "compose down --volumes" ]]; then touch "$STUB_AFTER_DOWN"; fi
exit 0
`.replace(/\\\$/g, '$');

/** A stub that only records its call. */
export const LOGGING_STUB = '#!/bin/bash\necho "$(basename "$0") $*" >> "$DV_STUB_LOG"\nexit "${STUB_EXIT:-0}"\n';

export const stubs = {
  git: '#!/bin/bash\nexit 0\n',
  docker: DEFAULT_DOCKER,
  node: '#!/bin/bash\necho "node $*" >> "$DV_STUB_LOG"\nif [ "$1" = --version ]; then echo v24.1.0; fi\nexit 0\n',
  npm: LOGGING_STUB,
};

function findOnPath(name) {
  for (const dir of (process.env.PATH ?? '').split(path.delimiter)) {
    const candidate = path.join(dir, name);
    if (dir !== '' && existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * A temp repo copy (scripts only, so `reset --all` can delete its `.secrets/`) plus a fake PATH
 * that holds the core tools and the given stub binaries. `stubs` maps a name to a bash script body,
 * `null` leaves the tool out.
 */
export function createSandbox({ stubs: overrides = {}, copy = ['dropvault.sh', 'dropvault.ps1', 'dev.mjs'] } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'dv-script-'));
  const bin = path.join(root, 'bin');
  const repo = path.join(root, 'repo');
  const log = path.join(root, 'stub.log');
  mkdirSync(bin);
  mkdirSync(path.join(repo, 'scripts'), { recursive: true });
  writeFileSync(log, '');
  for (const name of copy) {
    const from = path.join(repoRoot, 'scripts', name);
    if (existsSync(from)) copyFileSync(from, path.join(repo, 'scripts', name));
  }
  for (const name of CORE_TOOLS) {
    const real = findOnPath(name);
    if (real !== null) symlinkSync(real, path.join(bin, name));
  }
  for (const [name, body] of Object.entries({ ...stubs, ...overrides })) {
    if (body === null) continue;
    rmSync(path.join(bin, name), { force: true });
    writeFileSync(path.join(bin, name), body);
    chmodSync(path.join(bin, name), 0o755);
  }
  return {
    root, bin, repo, log,
    logLines: () => readFileSync(log, 'utf8').split('\n').filter(Boolean),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
    run: (args, options = {}) => runScript(args, { ...options, sandbox: { bin, repo, log, root } }),
  };
}

const bashPath = () => process.env.DV_TEST_BASH ?? (existsSync('/bin/bash') ? '/bin/bash' : 'bash');

/** Spawns dropvault.sh (or .ps1 on Windows) with the fake PATH. DV_TEST=1 unless `testMode: false`. */
export function runScript(args, { sandbox, env = {}, input, testMode = true, script = isWindows ? 'ps1' : 'sh' } = {}) {
  // In test mode the port check defaults to port 1 (nothing listens there), so the real
  // 5173/8080/8081/8025/5432 on the machine (CI starts postgres and mailpit) never leak in.
  const childEnv = { PATH: sandbox.bin, HOME: sandbox.root, DV_STUB_LOG: sandbox.log, ...(testMode ? { DV_CHECK_PORTS: '1' } : {}), ...env };
  if (testMode) childEnv.DV_TEST = '1';
  else delete childEnv.DV_TEST;
  const file = path.join(sandbox.repo, 'scripts', script === 'ps1' ? 'dropvault.ps1' : 'dropvault.sh');
  const [command, commandArgs] =
    script === 'ps1'
      ? ['powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file, ...args]]
      : [bashPath(), [file, ...args]];
  const result = spawnSync(command, commandArgs, { cwd: sandbox.repo, env: childEnv, input: input ?? '', encoding: 'utf8', timeout: 60_000 });
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}
