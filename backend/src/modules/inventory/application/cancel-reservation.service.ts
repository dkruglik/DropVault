import type { Clock } from '../../../shared/clock/index.js';
import { NotFoundError } from '../../../shared/errors/index.js';
import { ReservationNotActiveError } from './errors.js';
import type { InventoryUnitOfWork } from './ports.js';

/** F2: the owner releases an active hold; nothing else can end or move a hold (Brief §2.3). */
export class CancelReservationService {
  constructor(
    private readonly uow: InventoryUnitOfWork,
    private readonly clock: Clock,
  ) {}

  async cancel(reservationId: string, playerId: string): Promise<void> {
    await this.uow.transaction(async (tx) => {
      const reservation = await tx.lockReservation(reservationId);
      if (reservation?.buyerId !== playerId) throw new NotFoundError();
      if (reservation.status !== 'active') throw new ReservationNotActiveError();
      await tx.releaseReservations([reservationId], 'released', this.clock.now());
    });
  }
}
