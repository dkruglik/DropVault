import type { OrderStatus } from '@dropvault/shared';
import { DvBadge } from '../../../shared/ds';
import { ORDER_STATUS_LABELS } from '../labels';

const COLORS: Record<OrderStatus, string> = {
  pending_payment: 'gray',
  confirmed: 'green',
  failed: 'gray',
  refund_pending: 'yellow',
  refunded: 'blue',
  refund_failed: 'red',
};

/** `refund_failed` is the one that needs a human: filled red, with the words (never color alone). */
export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return (
    <DvBadge color={COLORS[status]} variant={status === 'refund_failed' ? 'filled' : 'light'}>
      {ORDER_STATUS_LABELS[status]}
    </DvBadge>
  );
}
