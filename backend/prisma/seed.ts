import { fileURLToPath } from 'node:url';
import { loadSeedConfig } from '../src/config/index.js';
import { PasswordHasher } from '../src/shared/crypto/password-hasher.js';
import { SystemClock, type Clock } from '../src/shared/clock/index.js';
import { createPrismaClient, type PrismaClient } from '../src/shared/db/prisma-client.js';
import { buildOffers, GAMES, HANDLES, type SeedOffer } from './seed-data.js';

export interface SeedResult {
  readonly seededAt: string;
  readonly games: number;
  readonly offers: number;
  readonly players: number;
}

async function seedPlayers(prisma: PrismaClient, demoPassword: string): Promise<string> {
  const hasher = new PasswordHasher();
  let adminId = '';
  for (const handle of HANDLES) {
    const passwordHash = await hasher.hash(demoPassword);
    const data = {
      email: `${handle}@dropvault.local`,
      displayName: handle === 'admin' ? 'Admin' : `Player ${handle.slice('player'.length)}`,
      passwordHash,
      role: handle === 'admin' ? 'admin' : 'player',
    };
    const row = await prisma.player.upsert({ where: { handle }, create: { handle, ...data }, update: data });
    if (handle === 'admin') adminId = row.id;
  }
  return adminId;
}

function stockRow(o: SeedOffer): { offerId: string; totalUnits: number; available: number; reserved: number; sold: number } {
  const soldOut = o.state === 'sold_out';
  return {
    offerId: o.id,
    totalUnits: o.totalUnits,
    available: soldOut ? 0 : o.totalUnits,
    reserved: 0,
    sold: soldOut ? o.totalUnits : 0,
  };
}

/** One offer's rows in one transaction; windows of offers nobody reserved from follow the clock on every run. */
async function seedOffer(prisma: PrismaClient, o: SeedOffer, gameId: number, adminId: string): Promise<void> {
  const units = o.stockType === 'numbered' ? Array.from({ length: o.totalUnits }, (_, i) => ({ offerId: o.id, serial: i + 1 })) : [];
  await prisma.$transaction([
    prisma.offer.createMany({
      skipDuplicates: true,
      data: [{
        id: o.id, gameId, title: o.title, category: o.category, priceMinor: o.priceMinor, stockType: o.stockType,
        totalUnits: o.totalUnits, perPlayerLimit: o.perPlayerLimit, opensAt: o.opensAt, endsAt: o.endsAt, createdBy: adminId,
      }],
    }),
    prisma.offerStock.createMany({ skipDuplicates: true, data: [stockRow(o)] }),
    prisma.unit.createMany({ skipDuplicates: true, data: units }),
    prisma.offer.updateMany({ where: { id: o.id, reservations: { none: {} } }, data: { opensAt: o.opensAt, endsAt: o.endsAt } }),
  ]);
}

async function seedOffers(prisma: PrismaClient, offers: SeedOffer[], adminId: string): Promise<void> {
  const games = await prisma.game.findMany();
  const gameId = new Map(games.map((g) => [g.slug, g.id]));
  for (const o of offers) {
    const id = gameId.get(o.gameSlug);
    if (id === undefined) throw new Error(`seed: game "${o.gameSlug}" is missing`);
    await seedOffer(prisma, o, id, adminId);
  }
}

/** Idempotent: games, players and offers are keyed; offers are re-timed to the clock; demo hashes are rewritten from the current password. */
export async function runSeed(prisma: PrismaClient, clock: Clock, demoPassword: string): Promise<SeedResult> {
  const now = clock.now();
  const offers = buildOffers(now);
  for (const g of GAMES) {
    await prisma.game.upsert({ where: { slug: g.slug }, create: g, update: { name: g.name } });
  }
  const adminId = await seedPlayers(prisma, demoPassword);
  await seedOffers(prisma, offers, adminId);
  return { seededAt: now.toISOString(), games: GAMES.length, offers: offers.length, players: HANDLES.length };
}

async function main(): Promise<void> {
  const config = loadSeedConfig();
  if (!config.seedOnStart) {
    process.stdout.write('seed skipped: SEED_ON_START=false\n');
    return;
  }
  const prisma = createPrismaClient(config);
  try {
    const result = await runSeed(prisma, new SystemClock(), config.demoPassword);
    process.stdout.write(`seed finished ${JSON.stringify(result)}\n`);
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    const name = error instanceof Error ? error.name : typeof error;
    process.stderr.write(`seed failed: ${name}\n`);
    process.exit(1);
  });
}
