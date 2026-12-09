import type { AdminDropsResponse, CreateDropRequest, KpiResponse } from '@dropvault/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { useServices } from '../../../app/services';
import { useDocumentVisible } from '../../../shared/hooks/useDocumentVisible';
import { useRefetchOnVisible } from '../../../shared/hooks/useRefetchOnVisible';
import { pollEvery } from './pollInterval';

export const ADMIN_DROPS_KEY = 'admin-drops';
export const ADMIN_KPI_KEY = ['admin-kpi'] as const;
export const DROPS_PAGE_SIZE = 20;

/**
 * One request per 2 s refreshes the counters of every drop on the page (D10, REQ-29), paused while the tab is hidden.
 * The page list is a single query, so the request count does not grow with the number of drops.
 */
export function useAdminDrops(page: number): UseQueryResult<AdminDropsResponse> {
  const { backoffice } = useServices();
  const visible = useDocumentVisible();
  const result = useQuery({
    queryKey: [ADMIN_DROPS_KEY, page],
    queryFn: () => backoffice.drops(page, DROPS_PAGE_SIZE),
    placeholderData: keepPreviousData,
    staleTime: 0,
    refetchInterval: pollEvery(visible),
    refetchIntervalInBackground: false,
  });
  useRefetchOnVisible(visible, result.refetch);
  return result;
}

/** The KPI tiles follow the same 2 s rhythm: a refund turning `refund_failed` should show without a reload. */
export function useKpi(): UseQueryResult<KpiResponse> {
  const { backoffice } = useServices();
  const visible = useDocumentVisible();
  const result = useQuery({
    queryKey: ADMIN_KPI_KEY,
    queryFn: () => backoffice.kpi(),
    staleTime: 0,
    refetchInterval: pollEvery(visible),
    refetchIntervalInBackground: false,
  });
  useRefetchOnVisible(visible, result.refetch);
  return result;
}

export function useSetPaused() {
  const { backoffice } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, paused }: { id: string; paused: boolean }) => (paused ? backoffice.pause(id) : backoffice.resume(id)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [ADMIN_DROPS_KEY] }),
  });
}

export function useCreateDrop() {
  const { backoffice } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: CreateDropRequest) => backoffice.createDrop(request),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [ADMIN_DROPS_KEY] }),
  });
}
