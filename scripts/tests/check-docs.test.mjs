import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const read = (rel) => readFileSync(path.join(repoRoot, rel), 'utf8');
const headings = (text) => text.split('\n').filter((l) => /^#{1,6} /.test(l));

describe('DECISIONS.md skeleton', () => {
  const text = read('DECISIONS.md');

  it('has a heading for every decision D1..D49', () => {
    for (let n = 1; n <= 49; n++) expect(text, `D${n}`).toMatch(new RegExp(`^### D${n} `, 'm'));
  });

  it('has the rule exceptions section and the AI workflow section', () => {
    const h = headings(text).join('\n');
    expect(h).toMatch(/^## Design decisions/m);
    expect(h).toMatch(/^## Rule exceptions and interpretations/m);
    expect(h).toMatch(/^## AI workflow/m);
  });
});

describe('AI_LOG.md', () => {
  const text = read('AI_LOG.md');

  it('has the title and a dated entry per iteration with a prompt line', () => {
    expect(text).toMatch(/^# AI log/m);
    expect(text).toMatch(/^## it-1 /m);
    expect(text).toMatch(/^Prompt: /m);
  });
});

describe('CLAUDE.md DropVault section', () => {
  const text = read('CLAUDE.md');
  const section = text.slice(text.indexOf('## DropVault'));

  it('keeps the existing @AGENT.md import above the section', () => {
    expect(text.indexOf('@AGENT.md')).toBeGreaterThanOrEqual(0);
    expect(text.indexOf('@AGENT.md')).toBeLessThan(text.indexOf('## DropVault'));
  });

  it('has the required subsections', () => {
    const h = headings(section).join('\n');
    for (const name of ['Stack', 'Layout', 'Commands', 'Inventory SQL rules', 'Plan and rule exceptions', 'AI_LOG discipline']) {
      expect(h, name).toContain(`### ${name}`);
    }
  });

  it('states that Docker must be running for npm run verify', () => {
    expect(section).toMatch(/Docker must be running for `npm run verify`/);
  });

  it('points at the plan and the rule exceptions', () => {
    expect(section).toContain('docs/plans/dropvault_mvp.plan.md');
    expect(section).toContain('§2.2');
  });
});

describe('DECISIONS.md filled sections', () => {
  const text = read('DECISIONS.md');

  it('has the deliverable sections', () => {
    const h = headings(text).join('\n');
    for (const name of ['Caching', 'Latency', 'Scale', 'Security', 'Own KPI', 'Implementation decisions']) {
      expect(h, name).toMatch(new RegExp(`^## ${name}`, 'm'));
    }
  });

  it('gives each of the seven decisions options, a choice and a trade-off', () => {
    for (let n = 1; n <= 7; n++) {
      const start = text.indexOf(`### D${n} `);
      const body = text.slice(start, text.indexOf(`### D${n + 1} `));
      for (const label of ['Options considered:', 'Choice:', 'Trade-off:']) expect(body, `D${n} ${label}`).toContain(label);
    }
  });

  it('records the implementation decisions marked with their date', () => {
    const section = text.slice(text.indexOf('## Implementation decisions'));
    expect((section.match(/\(implementation, 2026-12-09\)/g) ?? []).length).toBeGreaterThanOrEqual(10);
    for (const needle of ['WEBHOOK_AMOUNT_MISMATCH', 'amount_mismatch', 'P2028', 'SERVICE_BUSY', 'dropvault_test', 'DV_PG_HOST', '--accept-source-agreements', 'sweeper']) {
      expect(section, needle).toContain(needle);
    }
  });
});

const buffer = readFileSync(path.join(repoRoot, 'README.md'));
const text = buffer.toString('utf8');
const section = (title) => {
  const start = text.search(new RegExp(`^## ${title}`, 'm'));
  expect(start, `section ${title}`).toBeGreaterThanOrEqual(0);
  const rest = text.slice(start + 3);
  const next = rest.search(/^## /m);
  return next < 0 ? rest : rest.slice(0, next);
};

describe('README.md', () => {
  it('is UTF-8 text starting with the title, not UTF-16', () => {
    expect(buffer.includes(0)).toBe(false);
    expect(text.startsWith('# DropVault')).toBe(true);
  });

  it('has every required section', () => {
    for (const title of [
      'What it is', 'Quick start', 'Let Claude do it', 'Prerequisites', 'URLs and test logins', 'Demo script',
      'Demo a late payment', 'Tests and the proof run', 'Dev mode', 'Architecture', 'Troubleshooting', 'What I cut',
    ]) section(title);
  });

  it.each([
    ['Windows', 'powershell -ExecutionPolicy Bypass -File scripts\\dropvault.ps1 up'],
    ['macOS / Linux', 'bash scripts/dropvault.sh up'],
  ])('quick start for %s has at most 3 numbered steps and the command', (os, command) => {
    const quick = section('Quick start');
    const start = quick.indexOf(`### ${os}`);
    expect(start, os).toBeGreaterThanOrEqual(0);
    const rest = quick.slice(start + 4);
    const next = rest.search(/^### /m);
    const block = next < 0 ? rest : rest.slice(0, next);
    const steps = block.split('\n').filter((l) => /^\d+\. /.test(l));
    expect(steps.length).toBeGreaterThanOrEqual(2);
    expect(steps.length).toBeLessThanOrEqual(3);
    expect(block).toContain(command);
    expect(block).toContain('git clone');
  });

  it('offers the plain compose alternative and the verify skill', () => {
    expect(section('Quick start')).toContain('docker compose up -d --wait');
    expect(section('Let Claude do it')).toContain('/verify-dropvault');
    expect(section('Let Claude do it')).toContain('.claude/skills/verify-dropvault/SKILL.md');
  });

  it('lists the prerequisites with the install commands of the scripts', () => {
    const prereq = section('Prerequisites');
    for (const needle of ['winget install -e --id Git.Git', 'winget install -e --id Docker.DockerDesktop', 'brew install git', 'brew install --cask docker', 'apt-get install -y git', 'dnf install -y git', 'install-prereqs']) {
      expect(prereq, needle).toContain(needle);
    }
  });

});

describe('README.md content', () => {
  it('lists the test logins by handle and shows how to get the password', () => {
    const logins = section('URLs and test logins');
    expect(logins).toContain('`admin`');
    for (let n = 1; n <= 10; n++) expect(logins, `player${n}`).toMatch(new RegExp(`player${n}\\b`));
    expect(logins).toContain('bash scripts/dropvault.sh urls');
    expect(logins).toContain('scripts\\dropvault.ps1 urls');
    expect(logins).toContain('.secrets/demo_password');
  });

  it('documents every subcommand of dropvault.sh', () => {
    const script = read('scripts/dropvault.sh');
    const subcommands = /^SUBCOMMANDS="([^"]+)"/m.exec(script)[1].split(' ');
    for (const name of subcommands) expect(text, name).toMatch(new RegExp(`\\b${name}\\b`));
  });

  it('names only npm scripts that exist', () => {
    const scripts = new Set();
    for (const rel of ['package.json', 'backend/package.json', 'frontend/package.json']) {
      for (const key of Object.keys(JSON.parse(read(rel)).scripts ?? {})) scripts.add(key);
    }
    const used = [...text.matchAll(/npm run ([a-z][\w:-]*)/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(0);
    for (const name of used) expect(scripts.has(name), name).toBe(true);
  });

  it('covers the troubleshooting topics and the cut list', () => {
    const trouble = section('Troubleshooting');
    for (const topic of ['port', 'Docker is not running', 'WSL2', 'Apple Silicon', 'proxy', 'line ending', 'SELinux', 'reset --all', 'exit 7']) {
      expect(trouble.toLowerCase(), topic).toContain(topic.toLowerCase());
    }
    expect(section('What I cut').length).toBeGreaterThan(100);
  });

  it('states what was not measured or verified', () => {
    expect(text).toMatch(/not measured/i);
    expect(text).toMatch(/not verified/i);
  });

  it('holds no email, password, IP address or foreign hostname (rule 60)', () => {
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.-]+/);
    expect(text).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
    expect(text).not.toMatch(/password\s*[:=]\s*[`'"]?\w{6,}/i);
    const hosts = [...text.matchAll(/https?:\/\/([^/\s:)`'"<]+)/g)].map((m) => m[1]);
    for (const host of hosts) expect(host, host).toBe('localhost');
  });
});

describe('AI_LOG.md run entry', () => {
  const text = read('AI_LOG.md');

  it('records the run prompt verbatim and the review instruction', () => {
    expect(text).toContain('Use /am-feature-impl for impl docs\\plans\\dropvault_mvp.plan.md. use DV-rev agent for /review-suite:review in case connect issue communicate with it directly. During review\'s fixes, fix all findings. Project is empty, you can start from scaffold');
    expect(text).toContain('use DV-rev for review');
  });

  it('keeps the it-1 entry and says clean-machine timing was not measured', () => {
    expect(text).toMatch(/^## it-1 /m);
    expect(text).toMatch(/not measured/i);
  });
});

describe('README.md setup sections', () => {
  it('puts the verify skill before the manual quick start and explains how to use it', () => {
    expect(text.search(/^## Let Claude do it/m)).toBeLessThan(text.search(/^## Quick start/m));
    const skill = section('Let Claude do it');
    for (const needle of ['Claude Code', 'Docker mode', 'dev mode', 'urls', '.secrets/demo_password', 'proof']) {
      expect(skill, needle).toContain(needle);
    }
  });

  it('keeps the plain compose alternative free of claims about the script', () => {
    const quick = section('Quick start');
    const plain = quick.slice(quick.indexOf('### The plain alternative'));
    expect(plain).toContain('docker compose up -d --wait');
    expect(plain).not.toMatch(/`up` checks the prerequisites/);
  });
});
