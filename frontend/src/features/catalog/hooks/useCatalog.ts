import type { GamesResponse, OffersResponse } from '@dropvault/shared';
import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useServices } from '../../../app/services';
import { useDocumentVisible } from '../../../shared/hooks/useDocumentVisible';
import { useRefetchOnVisible } from '../../../shared/hooks/useRefetchOnVisible';
import { OFFERS_KEY, STOCK_POLL_MS } from '../../../shared/lib/polling';

export function useGames(): UseQueryResult<GamesResponse> {
  const { catalog } = useServices();
  return useQuery({ queryKey: ['games'], queryFn: () => catalog.games(), staleTime: 5 * 60_000 });
}

/** One request per 2 s refreshes every card's `remaining` and state (D10); paused while the tab is hidden. */
export function useOffers(search: string): UseQueryResult<OffersResponse> {
  const { catalog } = useServices();
  const visible = useDocumentVisible();
  const result = useQuery({
    queryKey: [OFFERS_KEY, search],
    queryFn: () => catalog.offers(search),
    placeholderData: keepPreviousData,
    staleTime: 0,
    refetchInterval: visible ? STOCK_POLL_MS : false,
    refetchIntervalInBackground: false,
  });
  useRefetchOnVisible(visible, result.refetch);
  return result;
}
