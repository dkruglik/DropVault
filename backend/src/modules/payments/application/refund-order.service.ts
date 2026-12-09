import type { Clock } from '../../../shared/clock/index.js';
import { NotFoundError } from '../../../shared/errors/index.js';
import { NotRefundableError } from './errors.js';
import type { PaymentsUnitOfWork } from './ports.js';
import type { AfterCommit } from './process-webhook.service.js';

/** F8: the two admin actions that put an order into `refund_pending`; `RefundJob` then calls the provider (D43). */
export class RefundOrderService {
  constructor(
    private readonly uow: PaymentsUnitOfWork,
    private readonly clock: Clock,
    private readonly after: AfterCommit,
  ) {}

  /** Refund a `confirmed` order; anything else is `409 NOT_REFUNDABLE`. */
  refund(orderId: string, actorId: string): Promise<void> {
    return this.start(orderId, actorId, 'confirmed');
  }

  /** Retry a `refund_failed` order (attempts reset); anything else is `409 NOT_REFUNDABLE`. */
  retry(orderId: string, actorId: string): Promise<void> {
    return this.start(orderId, actorId, 'refund_failed');
  }

  private async start(orderId: string, actorId: string, from: 'confirmed' | 'refund_failed'): Promise<void> {
    await this.uow.transaction(async (tx) => {
      const order = await tx.lockOrder({ orderId, sessionId: '' });
      if (order === null) throw new NotFoundError();
      if (order.status !== from) throw new NotRefundableError();
      await tx.startAdminRefund(orderId, from, actorId, this.clock.now());
    });
    this.after.refundDue();
  }
}
