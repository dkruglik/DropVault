import type { StockResponse, UnitsResponse } from '@dropvault/shared';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useServices } from '../../../app/services';
import { STOCK_POLL_MS } from '../../../shared/lib/polling';
import { useRefetchOnVisible } from '../../../shared/hooks/useRefetchOnVisible';
import { useDocumentVisible } from '../../../shared/hooks/useDocumentVisible';

export function useLiveStock(offerId: string): UseQueryResult<StockResponse> {
  const { offers } = useServices();
  const visible = useDocumentVisible();
  const result = useQuery({
    queryKey: ['stock', offerId],
    queryFn: () => offers.stock(offerId),
    refetchInterval: visible ? STOCK_POLL_MS : false,
    refetchIntervalInBackground: false,
    staleTime: 0,
  });
  useRefetchOnVisible(visible, result.refetch);
  return result;
}

export function useLiveUnits(offerId: string, enabled: boolean): UseQueryResult<UnitsResponse> {
  const { offers } = useServices();
  const visible = useDocumentVisible();
  const result = useQuery({
    queryKey: ['units', offerId],
    queryFn: () => offers.units(offerId),
    enabled,
    refetchInterval: visible ? STOCK_POLL_MS : false,
    refetchIntervalInBackground: false,
    staleTime: 0,
  });
  useRefetchOnVisible(visible, result.refetch);
  return result;
}
