import { deriveDropState, type DropState } from '../../catalog/index.js';
import type { Clock } from '../../../shared/clock/index.js';
import { NotFoundError, ValidationError } from '../../../shared/errors/index.js';
import type { CatalogCache, DropRecord, DropRepository, NewDrop, StockCounts } from './ports.js';

export interface DropView extends DropRecord {
  readonly state: DropState;
}

export function toDropView(record: DropRecord, now: Date): DropView {
  return { ...record, state: deriveDropState(now, record, record.available) };
}

/** F8 Create a drop (D28): one transaction writes the offer, its stock, its units and the audit row; then the cache is cleared. */
export class CreateDropService {
  constructor(
    private readonly drops: DropRepository,
    private readonly cache: CatalogCache,
    private readonly clock: Clock,
  ) {}

  async create(input: NewDrop, actorId: string): Promise<DropView> {
    const now = this.clock.now();
    if (input.endsAt.getTime() <= now.getTime()) throw new ValidationError(['endsAt']);
    const id = await this.drops.create(input, actorId, now);
    this.cache.invalidateCatalogCache();
    const record = await this.drops.find(id);
    if (record === null) throw new Error('created drop not found');
    return toDropView(record, now);
  }
}

export class ListDropsService {
  constructor(private readonly drops: DropRepository, private readonly clock: Clock) {}

  async list(page: number, pageSize: number): Promise<{ drops: DropView[]; total: number; serverNow: Date }> {
    const now = this.clock.now();
    const { rows, total } = await this.drops.list(pageSize, (page - 1) * pageSize);
    return { drops: rows.map((r) => toDropView(r, now)), total, serverNow: now };
  }
}

/** REQ-29: live counters straight from the database, never cached. */
export class DropStockService {
  constructor(private readonly drops: DropRepository, private readonly clock: Clock) {}

  async stock(id: string): Promise<{ counts: StockCounts; serverNow: Date }> {
    const counts = await this.drops.stock(id);
    if (counts === null) throw new NotFoundError();
    return { counts, serverNow: this.clock.now() };
  }
}

/** D21: pause and resume a drop; paused is a flag on the offer, so the catalog cache is cleared too. */
export class SetDropPausedService {
  constructor(
    private readonly drops: DropRepository,
    private readonly cache: CatalogCache,
    private readonly clock: Clock,
  ) {}

  async set(id: string, paused: boolean, actorId: string): Promise<{ pausedAt: Date | null }> {
    const result = await this.drops.setPaused(id, paused, actorId, this.clock.now());
    if (result === null) throw new NotFoundError();
    this.cache.invalidateCatalogCache();
    return result;
  }
}
