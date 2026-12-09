import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { BrowserRouter } from 'react-router';
import { SESSION_KEY } from '../features/auth/hooks/useSession';
import { DsProvider } from '../shared/ds/DsProvider';
import { ApiClient, ApiError } from '../shared/lib/api-client';
import { config } from './config';
import { createServices, ServicesProvider } from './services';

/** Client errors (4xx) are answers, not outages: retrying them only delays the message. */
function shouldRetry(failures: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false;
  return failures < 2;
}

export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: shouldRetry } } }));
  const [services] = useState(() =>
    createServices(new ApiClient({ baseUrl: config.apiBaseUrl, onUnauthorized: () => queryClient.setQueryData(SESSION_KEY, null) })),
  );
  return (
    <DsProvider>
      <QueryClientProvider client={queryClient}>
        <ServicesProvider services={services}>
          <BrowserRouter>{children}</BrowserRouter>
        </ServicesProvider>
      </QueryClientProvider>
    </DsProvider>
  );
}
