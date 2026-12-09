import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadSeedConfig } from '../src/config/index.js';
import { FakeClock } from '../src/shared/clock/index.js';
import { PasswordHasher } from '../src/shared/crypto/password-hasher.js';
import { createPrismaClient } from '../src/shared/db/prisma-client.js';
import { GAMES, HANDLES } from './seed-data.js';
import { runSeed } from './seed.js';

// A seed run writes 150 offers and thousands of unit rows; a slow CI runner took just over 5 s.
vi.setConfig({ testTimeout: 30_000 });

const prisma = createPrismaClient();
const hasher = new PasswordHasher();
const MIN = 60_000;
const clock = new FakeClock(new Date('2026-12-09T12:00:00Z'));
const PASSWORD_A = 'DEMO-PASSWORD-AAAA';
const PASSWORD_B = 'DEMO-PASSWORD-BBBB';
const gameSlugs = GAMES.map((g) => g.slug);
const seeded = { game: { slug: { in: gameSlugs } } };
let tmp: string;
const STATE_COUNTS = { ended: 40, upcoming: 50, soldOut: 10, live: 50 };

async function stateCounts(now: Date): Promise<typeof STATE_COUNTS> {
  const offers = await prisma.offer.findMany({ where: seeded, include: { stock: true } });
  const count = (f: (o: (typeof offers)[number]) => boolean): number => offers.filter(f).length;
  return {
    ended: count((o) => o.endsAt <= now),
    upcoming: count((o) => o.opensAt > now),
    soldOut: count((o) => o.opensAt <= now && o.endsAt > now && o.stock?.available === 0),
    live: count((o) => o.opensAt <= now && o.endsAt > now && (o.stock?.available ?? 0) > 0),
  };
}

beforeAll(async () => {
  tmp = mkdtempSync(path.join(tmpdir(), 'dv-seed-'));
  await runSeed(prisma, clock, PASSWORD_A);
}, 60_000);
afterAll(async () => {
  rmSync(tmp, { recursive: true, force: true });
  await prisma.$disconnect();
});

describe('REQ-1 counts', () => {
  it('seeds 3 games and 150 offers, 50 per game', async () => {
    expect(await prisma.game.count({ where: { slug: { in: gameSlugs } } })).toBe(3);
    expect(await prisma.offer.count({ where: seeded })).toBe(150);
    for (const slug of gameSlugs) expect(await prisma.offer.count({ where: { game: { slug } } })).toBe(50);
  });

  it('covers all four categories and both stock types, 20 % numbered with 50-300 serials', async () => {
    const offers = await prisma.offer.findMany({ where: seeded });
    expect(new Set(offers.map((o) => o.category))).toEqual(new Set(['currency_pack', 'skin', 'bundle', 'battle_pass']));
    const numbered = offers.filter((o) => o.stockType === 'numbered');
    expect(numbered).toHaveLength(30);
    expect(numbered.every((o) => o.totalUnits >= 50 && o.totalUnits <= 300)).toBe(true);
    expect(await prisma.unit.count({ where: { offer: seeded, status: 'free' } })).toBe(numbered.reduce((n, o) => n + o.totalUnits, 0));
  });

  it('spreads states 40 ended, 50 live, 10 sold out, 50 upcoming', async () => {
    expect(await stateCounts(clock.now())).toEqual(STATE_COUNTS);
  });

  it('keeps the 40/50/10/50 split after a rerun two days later (all seed offers are re-timed)', async () => {
    const later = new FakeClock(new Date(clock.now().getTime() + 2 * 24 * 60 * MIN));
    await runSeed(prisma, later, PASSWORD_A);
    try {
      expect(await stateCounts(later.now())).toEqual(STATE_COUNTS);
    } finally {
      await runSeed(prisma, clock, PASSWORD_A);
    }
  });

  it('keeps every stock row consistent', async () => {
    const stocks = await prisma.offerStock.findMany({ where: { offer: seeded } });
    expect(stocks).toHaveLength(150);
    expect(stocks.every((s) => s.available + s.reserved + s.sold === s.totalUnits)).toBe(true);
  });
});

describe('demo drops', () => {
  it('opens a pooled 5,000 drop at +3 min and a numbered 300 drop at +10 min', async () => {
    const demo = await prisma.offer.findMany({ where: { ...seeded, title: { startsWith: 'Demo Drop' } }, orderBy: { opensAt: 'asc' } });
    expect(demo).toHaveLength(2);
    const [pooled, numbered] = demo;
    expect(pooled?.opensAt.getTime()).toBe(clock.now().getTime() + 3 * MIN);
    expect([pooled?.stockType, pooled?.totalUnits, pooled?.perPlayerLimit]).toEqual(['pooled', 5000, 5]);
    expect(numbered?.opensAt.getTime()).toBe(clock.now().getTime() + 10 * MIN);
    expect([numbered?.stockType, numbered?.totalUnits, numbered?.perPlayerLimit]).toEqual(['numbered', 300, 2]);
    expect(await prisma.unit.count({ where: { offerId: numbered?.id } })).toBe(300);
  });

  it('seeds opening times relative to the clock it is given', async () => {
    const later = new FakeClock(new Date(clock.now().getTime() + 2 * MIN));
    await runSeed(prisma, later, PASSWORD_A);
    const first = await prisma.offer.findFirstOrThrow({ where: { ...seeded, title: { startsWith: 'Demo Drop: 5,000' } } });
    expect(first.opensAt.getTime()).toBe(later.now().getTime() + 3 * MIN);
    await runSeed(prisma, clock, PASSWORD_A);
  });
});

describe('players and idempotency', () => {
  it('seeds admin and player1..player10 with local emails', async () => {
    const players = await prisma.player.findMany({ where: { handle: { in: [...HANDLES] } } });
    expect(players).toHaveLength(11);
    expect(players.find((p) => p.handle === 'admin')?.role).toBe('admin');
    expect(players.find((p) => p.handle === 'player7')?.email).toBe('player7@dropvault.local');
  });

  it('a rerun creates no duplicates', async () => {
    await runSeed(prisma, clock, PASSWORD_A);
    expect(await prisma.game.count({ where: { slug: { in: gameSlugs } } })).toBe(3);
    expect(await prisma.offer.count({ where: seeded })).toBe(150);
    expect(await prisma.offerStock.count({ where: { offer: seeded } })).toBe(150);
    expect(await prisma.player.count({ where: { handle: { in: [...HANDLES] } } })).toBe(11);
  });

  it('hashes the demo password and re-hashes it from the current file on rerun', async () => {
    const readHash = async (): Promise<string> => (await prisma.player.findUniqueOrThrow({ where: { handle: 'player1' } })).passwordHash;
    const before = await readHash();
    expect(before).not.toContain(PASSWORD_A);
    expect(await hasher.verify(PASSWORD_A, before)).toBe(true);
    const file = path.join(tmp, 'demo_password');
    writeFileSync(file, `${PASSWORD_B}\n`);
    const config = loadSeedConfig({ ...process.env, DEMO_PASSWORD_FILE: file });
    await runSeed(prisma, clock, config.demoPassword);
    const after = await readHash();
    expect(await hasher.verify(PASSWORD_B, after)).toBe(true);
    expect(await hasher.verify(PASSWORD_A, after)).toBe(false);
    expect(await hasher.verify(PASSWORD_B, (await prisma.player.findUniqueOrThrow({ where: { handle: 'admin' } })).passwordHash)).toBe(true);
  });
});
