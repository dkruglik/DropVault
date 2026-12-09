import { createHash } from 'node:crypto';

export const GAMES = [
  { slug: 'starfall-arena', name: 'Starfall Arena' },
  { slug: 'mythic-forge', name: 'Mythic Forge' },
  { slug: 'neon-drift', name: 'Neon Drift' },
] as const;

export const HANDLES = ['admin', ...Array.from({ length: 10 }, (_, i) => `player${i + 1}`)] as const;

export const OFFER_COUNT = 150;
export const DEMO_POOLED_INDEX = 10;
export const DEMO_NUMBERED_INDEX = 11;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type Category = 'currency_pack' | 'skin' | 'bundle' | 'battle_pass';
export type SeedState = 'ended' | 'live' | 'sold_out' | 'upcoming';

export interface SeedOffer {
  readonly id: string;
  readonly index: number;
  readonly gameSlug: string;
  readonly title: string;
  readonly category: Category;
  readonly priceMinor: bigint;
  readonly stockType: 'pooled' | 'numbered';
  readonly totalUnits: number;
  readonly perPlayerLimit: number;
  readonly opensAt: Date;
  readonly endsAt: Date;
  readonly state: SeedState;
  readonly demo: boolean;
}

const CATEGORIES: readonly Category[] = ['currency_pack', 'skin', 'bundle', 'battle_pass'];
const NOUNS: Record<Category, readonly string[]> = {
  currency_pack: ['Gem Pack', 'Credit Stash', 'Coin Chest', 'Star Shards'],
  skin: ['Dragon Skin', 'Phantom Skin', 'Chrome Skin', 'Ember Skin'],
  bundle: ['Starter Bundle', 'Dragon Hoard Bundle', 'Champion Bundle', 'Raider Bundle'],
  battle_pass: ['Season Pass', 'Elite Pass', 'Founders Pass', 'Vanguard Pass'],
};

/** Deterministic UUID for the i-th seeded offer, so reruns hit the same rows. */
export function offerId(index: number): string {
  const h = createHash('sha1').update(`dropvault-seed-offer-${index}`).digest('hex');
  const variant = ((parseInt(h.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** 10 cycles of 15: 4 ended, 5 live, 1 sold out, 5 upcoming = 40 / 50 / 10 / 50. */
export function stateOf(index: number): SeedState {
  const slot = index % 15;
  if (slot < 4) return 'ended';
  if (slot < 9) return 'live';
  if (slot === 9) return 'sold_out';
  return 'upcoming';
}

function windowFor(state: SeedState, index: number, now: number): { opensAt: Date; endsAt: Date } {
  const k = index % 7;
  switch (state) {
    case 'ended':
      return { opensAt: new Date(now - (10 + k) * DAY), endsAt: new Date(now - (1 + k) * DAY) };
    case 'upcoming':
      return { opensAt: new Date(now + (20 + k * 90) * MINUTE + DAY), endsAt: new Date(now + (8 + k) * DAY) };
    default:
      return { opensAt: new Date(now - (2 + k) * HOUR), endsAt: new Date(now + (3 + k) * DAY) };
  }
}

function demoOffer(index: number, now: number): Pick<SeedOffer, 'title' | 'category' | 'priceMinor' | 'stockType' | 'totalUnits' | 'perPlayerLimit' | 'opensAt' | 'endsAt'> {
  const pooled = index === DEMO_POOLED_INDEX;
  const opensIn = pooled ? 3 : 10;
  return {
    title: pooled ? 'Demo Drop: 5,000 Gem Packs' : 'Demo Drop: Dragon Skin (numbered)',
    category: pooled ? 'currency_pack' : 'skin',
    priceMinor: pooled ? 499n : 1999n,
    stockType: pooled ? 'pooled' : 'numbered',
    totalUnits: pooled ? 5000 : 300,
    perPlayerLimit: pooled ? 5 : 2,
    opensAt: new Date(now + opensIn * MINUTE),
    endsAt: new Date(now + (opensIn + 60) * MINUTE),
  };
}

/** Pure catalog generator: every time is relative to `now`. */
export function buildOffers(now: Date): SeedOffer[] {
  const t = now.getTime();
  return Array.from({ length: OFFER_COUNT }, (_, index) => {
    const demo = index === DEMO_POOLED_INDEX || index === DEMO_NUMBERED_INDEX;
    const state = stateOf(index);
    const category = CATEGORIES[index % 4] ?? 'skin';
    const numbered = index % 5 === 0;
    const base = {
      id: offerId(index),
      index,
      gameSlug: GAMES[index % 3]?.slug ?? GAMES[0].slug,
      state,
      demo,
      title: `${NOUNS[category][Math.floor(index / 4) % 4]} #${index + 1}`,
      category,
      priceMinor: BigInt(199 + ((index * 337) % 9800)),
      stockType: numbered ? ('numbered' as const) : ('pooled' as const),
      totalUnits: numbered ? 50 + ((index * 13) % 251) : 100 + ((index * 331) % 4901),
      perPlayerLimit: 1 + (index % 5),
      ...windowFor(state, index, t),
    };
    return demo ? { ...base, ...demoOffer(index, t) } : base;
  });
}
