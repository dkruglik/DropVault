import type { SessionUser } from '@dropvault/shared';
import { useMutation, useQuery, useQueryClient, type UseMutationResult } from '@tanstack/react-query';
import { useServices } from '../../../app/services';

export const SESSION_KEY = ['session'] as const;

export interface SessionState {
  user: SessionUser | null;
  isLoading: boolean;
  /** The session check itself failed (not "signed out"). */
  error: Error | null;
  retry: () => void;
}

export function useSession(): SessionState {
  const { auth } = useServices();
  const query = useQuery({ queryKey: SESSION_KEY, queryFn: () => auth.me(), staleTime: Infinity, retry: false });
  return { user: query.data ?? null, isLoading: query.isPending, error: query.error, retry: () => void query.refetch() };
}

export function useLogin(): UseMutationResult<SessionUser, Error, { handle: string; password: string }> {
  const { auth } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ handle, password }) => auth.login(handle, password),
    onSuccess: (user) => queryClient.setQueryData(SESSION_KEY, user),
  });
}

export function useLogout(): UseMutationResult<void, Error, void> {
  const { auth } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => auth.logout(),
    onSuccess: () => {
      // Drop everything owned by the old session, then record "signed out".
      // Keep the session query itself: removing it would detach the observers that must now see "signed out".
      queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== SESSION_KEY[0] });
      queryClient.setQueryData(SESSION_KEY, null);
    },
  });
}
