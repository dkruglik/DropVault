#!/usr/bin/env node
// Reports leftover mentions of the dev mode after the `dev` cut fired (plan it-13, it-14).
// A line is fine when it carries `<!-- cut-note -->`. Usage: node scripts/check-cut.mjs [--root <dir>]
// With --root no path is excluded, so fixture trees keep their hits; without it the checker's own
// files and the fixtures are skipped.
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CUT_NOTE = '<!-- cut-note -->';
const PATTERNS = [/dev mode/i, /dev session/i, /dropvault\.(?:sh|ps1)\s+dev\b/i];
const SKIPPED_DIRS = new Set(['node_modules', '.git', '.secrets', 'dist', 'coverage', '.claude', '.cursor', '.vibe']);
const SKIPPED_PATHS = ['docs/plans/', 'scripts/check-cut.mjs', 'scripts/tests/check-cut.test.mjs', 'scripts/tests/fixtures/'];
const MAX_BYTES = 1_000_000;

function listFiles(dir, root, exclude) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(root, full).split(path.sep).join('/');
    if (exclude && SKIPPED_PATHS.some((skipped) => rel === skipped || rel.startsWith(skipped.endsWith('/') ? skipped : `${skipped}/`))) continue;
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name)) found.push(...listFiles(full, root, exclude));
    } else if (statSync(full).size <= MAX_BYTES) {
      found.push(full);
    }
  }
  return found;
}

/** @returns {{file: string, line: number, text: string}[]} */
export function findHits(root, { exclude = false } = {}) {
  const hits = [];
  for (const file of listFiles(root, root, exclude)) {
    const content = readFileSync(file, 'utf8');
    if (content.includes('\0')) continue;
    content.split('\n').forEach((text, index) => {
      if (!text.includes(CUT_NOTE) && PATTERNS.some((pattern) => pattern.test(text))) {
        hits.push({ file: path.relative(root, file).split(path.sep).join('/'), line: index + 1, text: text.trim() });
      }
    });
  }
  return hits;
}

export function main(argv) {
  const rootFlag = argv.indexOf('--root');
  const explicitRoot = rootFlag >= 0 ? argv[rootFlag + 1] : undefined;
  if (rootFlag >= 0 && !explicitRoot) {
    process.stderr.write('usage: node scripts/check-cut.mjs [--root <dir>]\n');
    return 2;
  }
  const root = explicitRoot ? path.resolve(explicitRoot) : fileURLToPath(new URL('..', import.meta.url));
  const hits = findHits(root, { exclude: !explicitRoot });
  for (const hit of hits) process.stdout.write(`${hit.file}:${hit.line}: ${hit.text}\n`);
  process.stdout.write(`${hits.length} hit(s)\n`);
  return hits.length === 0 ? 0 : 1;
}

const realPath = (p) => (process.platform === 'win32' ? realpathSync(p).toLowerCase() : realpathSync(p));
if (process.argv[1] && realPath(process.argv[1]) === realPath(fileURLToPath(import.meta.url))) {
  process.exit(main(process.argv.slice(2)));
}
