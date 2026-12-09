import type { AdminOrderDetail, AdminOrdersResponse } from '@dropvault/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useServices } from '../../../app/services';
import type { OrdersFilter } from '../services/BackofficeApi';
import { useDocumentVisible } from '../../../shared/hooks/useDocumentVisible';
import { useRefetchOnVisible } from '../../../shared/hooks/useRefetchOnVisible';
import { pollEvery } from './pollInterval';
import { ADMIN_KPI_KEY } from './useDrops';

const ORDERS_KEY = 'admin-orders';
export const ORDERS_PAGE_SIZE = 20;

export function useAdminOrders(filter: Omit<OrdersFilter, 'pageSize'>): UseQueryResult<AdminOrdersResponse> {
  const { backoffice } = useServices();
  return useQuery({
    queryKey: [ORDERS_KEY, filter],
    queryFn: () => backoffice.orders({ ...filter, pageSize: ORDERS_PAGE_SIZE }),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
}

/** While a refund is in progress the page re-reads the order every 2 s (visible tab only), then stops. */
export function useAdminOrder(id: string): UseQueryResult<AdminOrderDetail> {
  const { backoffice } = useServices();
  const visible = useDocumentVisible();
  const result = useQuery({
    queryKey: ['admin-order', id],
    queryFn: async () => (await backoffice.order(id)).order,
    retry: false,
    staleTime: 0,
    refetchInterval: pollEvery<AdminOrderDetail>(visible, (order) => order?.status === 'refund_pending'),
    refetchIntervalInBackground: false,
  });
  useRefetchOnVisible(visible, result.refetch);
  return result;
}

/** Refund and Retry refund answer with the order after the action; `refund_pending` and `refunded` are shown alike (D23, F8). */
export function useRefundAction(id: string, kind: 'refund' | 'retry') {
  const { backoffice } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => (await (kind === 'refund' ? backoffice.refund(id) : backoffice.retryRefund(id))).order,
    onSuccess: (order) => {
      queryClient.setQueryData(['admin-order', id], order);
      void queryClient.invalidateQueries({ queryKey: [ORDERS_KEY] });
      void queryClient.invalidateQueries({ queryKey: ADMIN_KPI_KEY });
    },
  });
}
