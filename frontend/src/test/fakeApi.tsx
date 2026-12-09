import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { createServices, ServicesProvider } from '../app/services';
import { SESSION_KEY } from '../features/auth/hooks/useSession';
import { DsProvider } from '../shared/ds/DsProvider';
import { ApiClient } from '../shared/lib/api-client';

export interface FakeReply {
  status?: number;
  body?: unknown;
}
export type FakeRoute = FakeReply | ((request: { url: URL; body: unknown }) => FakeReply | Promise<FakeReply>);
export interface FakeCall {
  method: string;
  path: string;
  search: string;
  body: unknown;
  headers: Record<string, string>;
}

/** The ApiClient boundary: routes are keyed "METHOD /path" (query ignored); unknown routes answer 404. */
export function fakeApi(routes: Record<string, FakeRoute>) {
  const calls: FakeCall[] = [];
  const table: Record<string, FakeRoute> = { 'GET /api/auth/csrf': { body: { csrfToken: 'test-token' } }, ...routes };
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input), 'http://localhost');
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined;
    calls.push({ method, path: url.pathname, search: url.search, body, headers: (init?.headers ?? {}) as Record<string, string> });
    const route = table[`${method} ${url.pathname}`];
    if (route === undefined) {
      return new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'Not found' } }), { status: 404 });
    }
    const reply = typeof route === 'function' ? await route({ url, body }) : route;
    const status = reply.status ?? 200;
    return new Response(status === 204 ? null : JSON.stringify(reply.body ?? {}), { status });
  }) as typeof fetch;
  return { fetchFn, calls, callsTo: (key: string): FakeCall[] => calls.filter((c) => `${c.method} ${c.path}` === key) };
}

export function renderApp(
  ui: ReactElement,
  api: ReturnType<typeof fakeApi>,
  route: string | { pathname: string; state?: unknown } = '/',
): RenderResult & { queryClient: QueryClient } {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const services = createServices(
    new ApiClient({ fetchFn: api.fetchFn, onUnauthorized: () => queryClient.setQueryData(SESSION_KEY, null) }),
  );
  const result = render(
    <DsProvider env="test">
      <QueryClientProvider client={queryClient}>
        <ServicesProvider services={services}>
          <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
        </ServicesProvider>
      </QueryClientProvider>
    </DsProvider>,
  );
  return { ...result, queryClient };
}

export const OFFER_ID = '11111111-1111-4111-8111-111111111111';
export const USER = { id: '22222222-2222-4222-8222-222222222222', handle: 'alice', displayName: 'Alice', role: 'player' as const };

export function stockBody(available: number, serverNow = '2026-12-09T12:00:00.000Z') {
  return { offerId: OFFER_ID, total: 10, available, reserved: 0, sold: 10 - available, serverNow };
}

export function offerBody(overrides: Record<string, unknown> = {}) {
  return {
    id: OFFER_ID,
    game: { id: 1, slug: 'astro', name: 'Astro Quest' },
    title: 'Gold Pack',
    category: 'currency_pack',
    priceMinor: 1999,
    currency: 'USD',
    stockType: 'pooled',
    totalUnits: 10,
    perPlayerLimit: 3,
    opensAt: '2026-12-09T11:00:00.000Z',
    endsAt: '2026-12-09T18:00:00.000Z',
    state: 'live',
    paused: false,
    remaining: 10,
    ...overrides,
  };
}
