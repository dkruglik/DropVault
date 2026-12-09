import type { OfferResponse, OffersResponse, ReservationResponse, ReserveRequest, ReserveResponse } from '@dropvault/shared';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useServices } from '../../../app/services';
import { OFFERS_KEY } from '../../../shared/lib/polling';

/** The catalog's polled list already holds this offer, so the page opens without a loading flash. */
function fromCatalog(queryClient: QueryClient, id: string): { data: OfferResponse; updatedAt: number } | undefined {
  for (const query of queryClient.getQueryCache().findAll({ queryKey: [OFFERS_KEY] })) {
    const list = query.state.data as OffersResponse | undefined;
    const offer = list?.items.find((o) => o.id === id);
    if (list !== undefined && offer !== undefined) {
      return { data: { offer, serverNow: list.serverNow }, updatedAt: query.state.dataUpdatedAt };
    }
  }
  return undefined;
}

export function useOffer(id: string): UseQueryResult<OfferResponse> {
  const { offers } = useServices();
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ['offer', id],
    queryFn: () => offers.getOffer(id),
    enabled: id !== '',
    staleTime: 10_000,
    initialData: () => fromCatalog(queryClient, id)?.data,
    initialDataUpdatedAt: () => fromCatalog(queryClient, id)?.updatedAt,
  });
}

export function useReservation(id: string): UseQueryResult<ReservationResponse> {
  const { offers } = useServices();
  return useQuery({ queryKey: ['reservation', id], queryFn: () => offers.getReservation(id), staleTime: 0 });
}

export function useReserve(): UseMutationResult<ReserveResponse, Error, ReserveRequest> {
  const { offers } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request) => offers.reserve(request),
    onSettled: (_data, _error, request) => {
      // A success or a conflict both change what the grid and counters should show.
      void queryClient.invalidateQueries({ queryKey: ['stock', request.offerId] });
      void queryClient.invalidateQueries({ queryKey: ['units', request.offerId] });
    },
  });
}

export function useCancelReservation(): UseMutationResult<void, Error, { id: string; offerId: string }> {
  const { offers } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id }) => offers.cancelReservation(id),
    onSuccess: (_void, { id, offerId }) => {
      queryClient.removeQueries({ queryKey: ['reservation', id] });
      void queryClient.invalidateQueries({ queryKey: ['stock', offerId] });
      void queryClient.invalidateQueries({ queryKey: ['units', offerId] });
    },
  });
}
