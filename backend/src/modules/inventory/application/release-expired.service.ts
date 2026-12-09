import type { Clock } from '../../../shared/clock/index.js';
import type { InventoryTx, InventoryUnitOfWork } from './ports.js';

export const LAZY_BATCH_SIZE = 100;
export const SWEEP_BATCH_SIZE = 500;

export interface ReleaseResult {
  readonly released: number;
  readonly batches: number;
}

/**
 * Returns the units of expired holds to stock (D4, F3). Orders are never touched (D39). A batch locks
 * its due reservations with SKIP LOCKED, so a row another transaction holds waits for the next run;
 * a released row is no longer `active`, so it is never picked again (rule 23).
 */
export class ReleaseExpiredService {
  constructor(
    private readonly uow: InventoryUnitOfWork,
    private readonly clock: Clock,
  ) {}

  /** Lazy expiry (F1 step 2a): batches of 100, each in its own short transaction, until a batch is not full. */
  async forOfferAll(offerId: string): Promise<ReleaseResult> {
    let released = 0;
    let batches = 0;
    for (;;) {
      const count = await this.uow.transaction((tx) => this.releaseBatch(tx, LAZY_BATCH_SIZE, offerId));
      if (count === 0) break;
      released += count;
      batches += 1;
      if (count < LAZY_BATCH_SIZE) break;
    }
    return { released, batches };
  }

  /**
   * One sweeper batch on the scheduler's locked transaction (D47). It is exactly one batch so the
   * transaction ends after one offer_stock round: a transaction that held a counter row and then
   * locked more units would invert D44. `more` asks the scheduler for another transaction.
   */
  async sweepBatch(tx: InventoryTx): Promise<{ released: number; more: boolean }> {
    const released = await this.releaseBatch(tx, SWEEP_BATCH_SIZE);
    return { released, more: released === SWEEP_BATCH_SIZE };
  }

  private async releaseBatch(tx: InventoryTx, limit: number, offerId?: string): Promise<number> {
    const now = this.clock.now();
    const ids = await tx.claimExpired({ now, limit, ...(offerId === undefined ? {} : { offerId }) });
    if (ids.length > 0) await tx.releaseReservations(ids, 'expired', now);
    return ids.length;
  }
}
