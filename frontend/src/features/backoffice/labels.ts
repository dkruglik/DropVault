import type { OrderStatus } from '@dropvault/shared';

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending_payment: 'Pending payment',
  confirmed: 'Confirmed',
  failed: 'Failed',
  refund_pending: 'Refund in progress',
  refunded: 'Refunded',
  refund_failed: 'Refund failed',
};

const instant = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'medium' });

export function formatInstant(iso: string | null): string {
  return iso === null ? '—' : instant.format(new Date(iso));
}

export function formatSerials(serials: readonly number[]): string {
  return serials.map((s) => `#${s}`).join(', ');
}
