import { AppError, ConflictError } from '../../../shared/errors/index.js';

/** The signature check is the only protection of the webhook (D30); the message never says which part failed. */
export class WebhookSignatureInvalidError extends AppError {
  constructor() {
    super('WEBHOOK_SIGNATURE_INVALID', 'Invalid webhook signature', 401);
  }
}

/** F8: only a `confirmed` order can be refunded, and only a `refund_failed` one retried. */
export class NotRefundableError extends ConflictError {
  constructor() {
    super('NOT_REFUNDABLE', 'The order cannot be refunded in its current state');
  }
}

/** The provider reports another amount or currency than the order's; the event changes nothing (422). */
export class WebhookAmountMismatchError extends AppError {
  constructor() {
    super('WEBHOOK_AMOUNT_MISMATCH', 'Webhook amount does not match the order', 422);
  }
}
