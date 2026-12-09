import type { Clock } from '../../../shared/clock/index.js';
import type { SessionPurgeRepository } from './ports.js';

export const PURGE_BATCH_SIZE = 500;
/** Bounds one tick's transaction (D47); a backlog beyond 10 000 rows continues at the next tick. */
export const MAX_BATCHES_PER_RUN = 20;

export interface PurgeResult {
  readonly deleted: number;
  readonly batches: number;
}

/**
 * Deletes expired sessions in batches of 500, at most 20 batches per run, until none is due
 * (rule 23: a backlog shrinks every interval until nothing expired is left). A failing batch throws; the scheduler logs it and the next interval retries.
 */
export class SessionPurgeJob {
  constructor(
    private readonly purge: SessionPurgeRepository,
    private readonly clock: Clock,
  ) {}

  async run(): Promise<PurgeResult> {
    let deleted = 0;
    let batches = 0;
    while (batches < MAX_BATCHES_PER_RUN) {
      const count = await this.purge.purgeExpiredBatch(this.clock.now(), PURGE_BATCH_SIZE);
      if (count === 0) break;
      deleted += count;
      batches += 1;
      if (count < PURGE_BATCH_SIZE) break;
    }
    return { deleted, batches };
  }
}
