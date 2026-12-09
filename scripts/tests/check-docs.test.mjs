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
