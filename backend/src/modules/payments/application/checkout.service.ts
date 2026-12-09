import type { Clock } from '../../../shared/clock/index.js';
import { NotFoundError } from '../../../shared/errors/index.js';
import { ReservationNotActiveError } from '../../inventory/index.js';
import type { PaymentProviderPort, PaymentsStore, PaymentsUnitOfWork } from './ports.js';

export interface CheckoutResult {
  readonly orderId: string;
  readonly redirectUrl: string;
}

/**
 * F4. The order is written in one transaction; the provider is called after it commits (no vendor
 * call inside a transaction, principle 9). Idempotent: a retry reuses the order and the provider key.
 */
export class CheckoutService {
  constructor(
    private readonly uow: PaymentsUnitOfWork,
    private readonly store: PaymentsStore,
    private readonly provider: PaymentProviderPort,
    private readonly clock: Clock,
  ) {}

  async checkout(reservationId: string, playerId: string): Promise<CheckoutResult> {
    const order = await this.uow.transaction(async (tx) => {
      const hold = await tx.inventory.lockReservationDetail(reservationId);
      if (hold?.buyerId !== playerId) throw new NotFoundError();
      if (hold.status !== 'active' || hold.expiresAt.getTime() <= this.clock.now().getTime()) {
        throw new ReservationNotActiveError();
      }
      const existing = await tx.findOrderByReservation(reservationId);
      if (existing !== null && existing.status !== 'pending_payment') throw new ReservationNotActiveError();
      return existing ?? (await tx.ensureOrder(hold));
    });
    const session = await this.provider.createSession({
      orderId: order.id, amountMinor: order.amountMinor, currency: order.currency,
    });
    await this.store.storeProviderSession(order.id, session.sessionId);
    return { orderId: order.id, redirectUrl: session.redirectUrl };
  }
}
