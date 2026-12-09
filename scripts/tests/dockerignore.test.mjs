import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const SKIPPED = new Set(['node_modules', '.git', '.secrets', 'dist', 'coverage']);

const REQUIRED_ENTRIES = [
  '.secrets', '**/.env*', '!**/.env.example', '**/node_modules', '**/dist', '**/coverage', '.git', 'backend/src/generated',
];

/** Non-comment, non-blank lines of a .dockerignore, trailing slashes removed. */
export function ignoreEntries(text) {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '' && !l.startsWith('#'))
    .map((l) => l.replace(/\/+$/, ''));
}

/** Dockerfile instructions with `\` continuations joined and comment lines dropped. */
function instructions(text) {
  const out = [];
  let current = '';
  for (const line of text.split(/\r?\n/)) {
    if (current === '' && line.trim().startsWith('#')) continue;
    const joined = line.replace(/\s*\\\s*$/, '');
    current += (current ? ' ' : '') + joined.trim();
    if (!/\\\s*$/.test(line)) {
      if (current !== '') out.push(current);
      current = '';
    }
  }
  if (current !== '') out.push(current);
  return out;
}

function sourcesOf(args) {
  if (args.startsWith('[')) {
    try {
      const list = JSON.parse(args);
      return list.slice(0, -1);
    } catch {
      return ['$unparseable'];
    }
  }
  const words = args.split(/\s+/).filter(Boolean);
  return words.slice(0, -1);
}

/** Problems of one Dockerfile against the build-context rules of plan it-1. */
export function dockerfileProblems(text) {
  const problems = [];
  for (const ins of instructions(text)) {
    const m = /^(COPY|ADD|RUN)\s+(.*)$/i.exec(ins);
    if (!m) continue;
    const verb = m[1].toUpperCase();
    let rest = m[2];
    if (verb === 'RUN') {
      if (/--mount=[^\s]*type=bind/.test(rest) && !/--mount=[^\s]*from=/.test(rest)) {
        problems.push('RUN --mount=type=bind without from=');
      }
      continue;
    }
    if (/<<-?\s*['"]?\w+/.test(rest)) {
      problems.push(`${verb} heredoc`);
      continue;
    }
    let fromStage = false;
    while (rest.startsWith('--')) {
      const flag = /^(--[a-z-]+)(?:=(\S*))?\s*/i.exec(rest);
      if (!flag) break;
      if (flag[1] === '--from') fromStage = true;
      rest = rest.slice(flag[0].length);
    }
    if (fromStage) continue;
    for (const src of sourcesOf(rest)) {
      if (verb === 'ADD' && /^[a-z]+:\/\//i.test(src)) {
        problems.push('ADD url');
        continue;
      }
      const bare = path.posix.normalize(src.replace(/\/+$/, '') || '/');
      if (bare === '.' || /[*?[]/.test(src) || src.includes('$')) problems.push(`${verb} source ${src}`);
    }
  }
  return problems;
}

function findDockerfiles(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED.has(entry.name)) found.push(...findDockerfiles(full));
    } else if (entry.name === 'Dockerfile') {
      found.push(full);
    }
  }
  return found;
}

describe('root .dockerignore', () => {
  const entries = ignoreEntries(readFileSync(path.join(repoRoot, '.dockerignore'), 'utf8'));

  it.each(REQUIRED_ENTRIES)('lists %s', (entry) => {
    expect(entries).toContain(entry);
  });

  it('re-includes .env.example only after the .env exclusion', () => {
    expect(entries.indexOf('!**/.env.example')).toBeGreaterThan(entries.indexOf('**/.env*'));
  });
});

describe('dockerfileProblems (fixtures)', () => {
  const bad = [
    'COPY . .', 'COPY ./ /app', 'COPY ./. /app', 'COPY .// /app', 'COPY * /app', 'COPY ./* /app', 'COPY backend/* /app',
    'COPY ** /app', 'COPY [a-z]* /app', 'COPY src? /app', 'COPY $SRC /app', 'COPY --chown=node:node . /app',
    'COPY --chmod=0755 --link . /app', 'COPY [".", "/app"]', 'COPY --chown=node:node [".", "/app"]',
    'COPY package.json \\\n  . /app', 'ADD https://example.com/x.tgz /x', 'ADD . /app', 'COPY <<EOF /x\nhello\nEOF',
    'RUN --mount=type=bind,target=/src npm ci', 'copy . /app',
  ];
  it.each(bad)('rejects %j', (line) => {
    expect(dockerfileProblems(`FROM node\n${line}\n`)).not.toEqual([]);
  });

  const good = [
    'COPY --from=build . /app', 'COPY --from=0 /app/dist /srv', 'COPY --from=caddy:2 /usr/bin/caddy /caddy',
    'COPY --chown=node:node backend/src/ backend/src/', 'COPY package.json package-lock.json ./',
    'RUN --mount=type=bind,from=build,target=/src ls', '# COPY . .\nCOPY a b',
  ];
  it.each(good)('accepts %j', (line) => {
    expect(dockerfileProblems(`FROM node\n${line}\n`)).toEqual([]);
  });
});

describe('every Dockerfile in the repo', () => {
  const files = findDockerfiles(repoRoot);

  it('includes backend, mock-pay and web', () => {
    const rel = files.map((f) => path.relative(repoRoot, f).split(path.sep).join('/'));
    expect(rel).toEqual(expect.arrayContaining(['backend/Dockerfile', 'mock-pay/Dockerfile', 'web/Dockerfile']));
  });

  it.each(files.map((f) => [path.relative(repoRoot, f), f]))('%s copies named paths only', (_name, file) => {
    expect(dockerfileProblems(readFileSync(file, 'utf8'))).toEqual([]);
  });
});
