import type { Purchase, ReceiptResponse } from '@dropvault/shared';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useServices } from '../../../app/services';

export const PURCHASES_KEY = ['purchases'] as const;
const PAGE_SIZE = 20;

export function usePurchases() {
  const { purchases } = useServices();
  const query = useInfiniteQuery({
    queryKey: PURCHASES_KEY,
    queryFn: ({ pageParam }) => purchases.list(pageParam, PAGE_SIZE),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
    staleTime: 0,
  });
  // A purchase created between two page loads shifts the pages, so one order can arrive twice.
  const items: Purchase[] = [...new Map((query.data?.pages ?? []).flatMap((p) => p.purchases).map((p) => [p.orderId, p])).values()];
  return { query, items };
}

export function useReceipt(id: string): UseQueryResult<ReceiptResponse> {
  const { purchases } = useServices();
  return useQuery({
    queryKey: ['receipt', id],
    queryFn: () => purchases.receipt(id),
    enabled: id !== '',
    retry: false,
  });
}

export function useClaimGift(token: string): UseMutationResult<Purchase, Error, void> {
  const { purchases } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => (await purchases.claim(token)).purchase,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: PURCHASES_KEY }),
  });
}
