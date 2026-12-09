import { expect } from 'vitest';
import { createInventoryModule, type InventoryModule } from '../../src/modules/inventory/index.js';
import { PasswordHasher } from '../../src/shared/crypto/password-hasher.js';
import type { Clock } from '../../src/shared/clock/index.js';
import { AppError } from '../../src/shared/errors/index.js';
import type { PrismaClient } from '../../src/shared/db/prisma-client.js';
import { T0 } from './fixtures.js';

/** One minute after the fixture offers open (they run T0 to T0 + 1 h). */
export const T_OPEN = new Date(T0.getTime() + 60_000);
export const HOLD_MINUTES = 7;
export const PASSWORD = 'correct horse battery';

const silentLog = { info: (): void => undefined };

export function inventoryFor(prisma: PrismaClient, clock: Clock, holdMinutes = HOLD_MINUTES): InventoryModule {
  return createInventoryModule({ prisma, clock, holdMinutes, log: silentLog });
}

export interface StockSnapshot {
  readonly total: number;
  readonly available: number;
  readonly reserved: number;
  readonly sold: number;
}

/** Reads the counters and asserts the invariant available + reserved + sold = total (and the unit counts for a numbered drop). */
export async function readStock(prisma: PrismaClient, offerId: string): Promise<StockSnapshot> {
  const row = await prisma.offerStock.findUniqueOrThrow({ where: { offerId } });
  const snap = { total: row.totalUnits, available: row.available, reserved: row.reserved, sold: row.sold };
  expect(snap.available + snap.reserved + snap.sold).toBe(snap.total);
  const units = await prisma.unit.groupBy({ by: ['status'], where: { offerId }, _count: true });
  if (units.length > 0) {
    const count = (s: string): number => units.find((u) => u.status === s)?._count ?? 0;
    expect({ free: count('free'), reserved: count('reserved'), sold: count('sold') })
      .toEqual({ free: snap.available, reserved: snap.reserved, sold: snap.sold });
  }
  return snap;
}

export interface Outcomes {
  ok: number;
  /** Error code to count; a non-AppError (a deadlock, a CHECK violation) is keyed `UNEXPECTED`. */
  errors: Record<string, number>;
}

export async function settle(promises: readonly Promise<unknown>[]): Promise<Outcomes> {
  const out: Outcomes = { ok: 0, errors: {} };
  for (const r of await Promise.allSettled(promises)) {
    if (r.status === 'fulfilled') out.ok += 1;
    else {
      const code = r.reason instanceof AppError ? r.reason.code : 'UNEXPECTED';
      out.errors[code] = (out.errors[code] ?? 0) + 1;
    }
  }
  return out;
}

/** Hashes the password once and sets it on every listed player so the HTTP tests can log in. */
export async function setPasswords(prisma: PrismaClient, ids: readonly string[]): Promise<void> {
  const passwordHash = await new PasswordHasher().hash(PASSWORD);
  await prisma.player.updateMany({ where: { id: { in: [...ids] } }, data: { passwordHash } });
}
