import type { OrderDisplayStatus, OrderResponse } from '@dropvault/shared';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useServices } from '../../../app/services';
import { useDocumentVisible } from '../../../shared/hooks/useDocumentVisible';
import { useRefetchOnVisible } from '../../../shared/hooks/useRefetchOnVisible';
import { ORDER_POLL_MS } from '../../../shared/lib/polling';

/** Statuses the webhook or the refund job will still change; every other one is final for this page. */
const SETTLING: ReadonlySet<OrderDisplayStatus> = new Set(['pending', 'refund_pending']);

export function isSettling(status: OrderDisplayStatus): boolean {
  return SETTLING.has(status);
}

/** How long an expired or cancelled order is re-checked: a late payment can still confirm or refund it (D5, D39). */
export const LATE_CHECK_MS = 120_000;
const LATE_CHECK: ReadonlySet<OrderDisplayStatus> = new Set(['expired', 'cancelled']);

export type OrderQuery = UseQueryResult<OrderResponse> & { checking: boolean };

/** Polls `GET /api/orders/:id` every 2 s while the order may still change and the tab is visible. */
export function useOrder(orderId: string): OrderQuery {
  const { checkout } = useServices();
  const visible = useDocumentVisible();
  const [lateWindowOpen, setLateWindowOpen] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setLateWindowOpen(false), LATE_CHECK_MS);
    return () => clearTimeout(timer);
  }, []);
  const result = useQuery({
    queryKey: ['order', orderId],
    queryFn: () => checkout.getOrder(orderId),
    enabled: orderId !== '',
    staleTime: 0,
    refetchInterval: (query) => {
      const status = query.state.data?.order.displayStatus;
      if (!visible || status === undefined) return false;
      return isSettling(status) || (lateWindowOpen && LATE_CHECK.has(status)) ? ORDER_POLL_MS : false;
    },
    refetchIntervalInBackground: false,
  });
  useRefetchOnVisible(visible, result.refetch);
  const status = result.data?.order.displayStatus;
  return { ...result, checking: lateWindowOpen && status !== undefined && LATE_CHECK.has(status) };
}
