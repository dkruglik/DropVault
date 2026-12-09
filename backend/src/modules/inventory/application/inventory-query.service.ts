import type { Clock } from '../../../shared/clock/index.js';
import { NotFoundError } from '../../../shared/errors/index.js';
import type { InventoryReader, ReservationRecord, StockCounters, UnitRecord } from './ports.js';

export interface Timed<T> {
  readonly value: T;
  readonly serverNow: Date;
}

/** Reads for the player-facing inventory routes; none of them is cached (D7). */
export class InventoryQueryService {
  constructor(
    private readonly reader: InventoryReader,
    private readonly clock: Clock,
  ) {}

  /** The owner's reservation; a hold past `expires_at` reads as `expired` even before the sweeper runs. */
  async reservation(reservationId: string, playerId: string): Promise<Timed<ReservationRecord>> {
    const record = await this.reader.findReservation(reservationId);
    if (record?.buyerId !== playerId) throw new NotFoundError();
    const serverNow = this.clock.now();
    const lapsed = record.status === 'active' && record.expiresAt <= serverNow;
    return { value: lapsed ? { ...record, status: 'expired' } : record, serverNow };
  }

  async stock(offerId: string): Promise<Timed<StockCounters>> {
    const value = await this.reader.findStock(offerId);
    if (value === null) throw new NotFoundError();
    return { value, serverNow: this.clock.now() };
  }

  async units(offerId: string, viewerId: string | null): Promise<Timed<UnitRecord[]>> {
    const value = await this.reader.findUnits(offerId, viewerId);
    if (value === null) throw new NotFoundError();
    return { value, serverNow: this.clock.now() };
  }
}
