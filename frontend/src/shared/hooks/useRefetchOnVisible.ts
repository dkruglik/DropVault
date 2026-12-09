import { useEffect, useRef } from 'react';

/** Runs `refetch` when the tab becomes visible again, so a returning player never sees stale data. */
export function useRefetchOnVisible(visible: boolean, refetch: () => unknown): void {
  const wasVisible = useRef(visible);
  useEffect(() => {
    if (visible && !wasVisible.current) void refetch();
    wasVisible.current = visible;
  }, [visible, refetch]);
}
