import type { Order } from '@dropvault/shared';

export interface OrderMessage {
  title: string;
  detail: string;
  /** Errors interrupt the reader (`role="alert"`); progress and good news wait for a pause (`role="status"`). */
  urgent: boolean;
}

const REFUNDED: Record<string, string> = {
  late_sold_out: 'Payment refunded — sold out',
  late_ended: 'Payment refunded — drop ended',
  late_limit: 'Payment refunded — purchase limit reached',
  admin: 'Refunded by support',
};
const WHY: Record<string, string> = {
  late_sold_out: 'The units were sold out by the time your payment arrived.',
  late_ended: 'The drop had ended by the time your payment arrived.',
  late_limit: 'This purchase would have gone over the purchase limit.',
  admin: 'Support started this refund.',
};

/** Plain-language text per display status (D39) and refund reason (D6). */
export function describeOrder(order: Pick<Order, 'displayStatus' | 'refundReason'>): OrderMessage {
  switch (order.displayStatus) {
    case 'pending':
      return { title: 'Waiting for the payment provider…', detail: 'This page updates by itself. You can leave it open.', urgent: false };
    case 'confirmed':
      return { title: 'Payment confirmed', detail: 'Your purchase is complete.', urgent: false };
    case 'failed':
      return { title: 'Payment failed', detail: 'If you were charged, we will confirm your purchase or refund you. Otherwise go back to the drop to try again.', urgent: true };
    case 'expired':
      return {
        title: 'Your reservation expired',
        detail: 'If you already paid, we will confirm your purchase or refund you. Check My purchases in a moment.',
        urgent: false,
      };
    case 'cancelled':
      return {
        title: 'Your reservation was cancelled',
        detail: 'If you already paid, we will confirm your purchase or refund you. Check My purchases in a moment.',
        urgent: false,
      };
    case 'refund_pending':
      return { title: 'Refund in progress', detail: whyOf(order.refundReason), urgent: false };
    case 'refund_failed':
      return { title: 'Refund delayed — our team has been alerted', detail: whyOf(order.refundReason), urgent: true };
    case 'refunded':
      return { title: REFUNDED[order.refundReason ?? ''] ?? 'Payment refunded', detail: 'The money is on its way back to you.', urgent: false };
  }
}

function whyOf(reason: Order['refundReason']): string {
  return (reason === null ? undefined : WHY[reason]) ?? 'Your payment is being returned.';
}
