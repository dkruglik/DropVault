import type { Clock } from '../../../shared/clock/index.js';
import type { ReservationDetail } from '../../inventory/index.js';
import { decideWebhook, type ReservationState, type WebhookDecision } from '../domain/payment-state-machine.js';
import type { LatePaymentPolicy } from './late-payment.policy.js';
import type {
  DeliveryOutcome, OrderRow, PaymentsStore, PaymentsTx, PaymentsUnitOfWork, ProviderEvent, WebhookOutcome,
} from './ports.js';

export interface WebhookInput extends ProviderEvent {
  /** `metadata.order_id` of the event; the provider session id is the fallback. */
  readonly orderId: string | null;
  /** What the provider says it captured; must equal the order's amount and currency. */
  readonly amountMinor: number;
  readonly currency: string;
}

/** Lazy expiry of the offer's stale holds before F6 looks for stock (F5 step 1a); `inventory`'s service. */
export interface HoldExpiry {
  forOfferAll(offerId: string): Promise<unknown>;
}

/** What runs after the transaction committed (F5 step 5). */
export interface AfterCommit {
  refundDue(): void;
}

function holdStateOf(hold: ReservationDetail, now: Date): ReservationState {
  if (hold.status === 'active') return hold.expiresAt.getTime() > now.getTime() ? 'active_fresh' : 'active_expired';
  // `confirmed` is only reachable for orders that ignore every event, so the table never reads it.
  return hold.status === 'expired' ? 'expired' : 'released';
}

/** F5: one signature-valid delivery, applied in one transaction; every known order gets an answer. */
export class ProcessWebhookService {
  constructor(
    private readonly uow: PaymentsUnitOfWork,
    private readonly store: PaymentsStore,
    private readonly expiry: HoldExpiry,
    private readonly late: LatePaymentPolicy,
    private readonly clock: Clock,
    private readonly after: AfterCommit,
  ) {}

  async process(event: WebhookInput): Promise<DeliveryOutcome> {
    const ref = { orderId: event.orderId, sessionId: event.sessionId };
    if (event.type === 'succeeded') {
      const offerId = await this.store.findOfferIdOfOrder(ref);
      if (offerId !== null) await this.expiry.forOfferAll(offerId);
    }
    const outcome = await this.uow.transaction((tx) => this.apply(tx, event));
    if (outcome === 'late_refunded') this.after.refundDue();
    return outcome;
  }

  private async apply(tx: PaymentsTx, event: WebhookInput): Promise<DeliveryOutcome> {
    const now = this.clock.now();
    const order = await tx.lockOrder({ orderId: event.orderId, sessionId: event.sessionId });
    if (order === null) {
      await tx.recordDelivery(event.providerEventId, null, 'unknown_order', now);
      return 'unknown_order';
    }
    if (event.amountMinor !== order.amountMinor || event.currency !== order.currency) {
      // Nothing is applied and the event id is not consumed; the route answers 422 (see DECISIONS.md).
      await tx.recordDelivery(event.providerEventId, order.id, 'amount_mismatch', now);
      return 'amount_mismatch';
    }
    if (!(await tx.recordEvent(order.id, event, now))) {
      await tx.recordDelivery(event.providerEventId, order.id, 'duplicate', now);
      return 'duplicate';
    }
    const hold = await tx.inventory.lockReservationDetail(order.reservationId);
    if (hold === null) throw new Error('order without reservation');
    const decision = decideWebhook(order.status, event.type, holdStateOf(hold, now));
    const outcome = await this.execute(tx, decision, order, hold, event, now);
    await tx.setEventOutcome(event.providerEventId, outcome);
    await tx.recordDelivery(event.providerEventId, order.id, outcome, now);
    return outcome;
  }

  private async execute(
    tx: PaymentsTx, decision: WebhookDecision, order: OrderRow, hold: ReservationDetail, event: WebhookInput, now: Date,
  ): Promise<WebhookOutcome> {
    if (decision.kind === 'ignore') return 'ignored_terminal';
    if (decision.kind === 'fail') {
      if (decision.release !== null) await tx.inventory.releaseReservations([hold.id], decision.release, now);
      await tx.markFailed(order.id, now);
      return 'applied';
    }
    if (decision.kind === 'confirm' && (await tx.inventory.confirmReservation(hold.id, order.id, now)) !== null) {
      await tx.markConfirmed(order.id, { sessionId: event.sessionId }, now);
      return 'applied';
    }
    // A late payment, or a confirm that lost the race to the sweeper or a cancel (zero rows).
    return this.late.resolve(tx, order, hold, event.sessionId, now);
  }
}
