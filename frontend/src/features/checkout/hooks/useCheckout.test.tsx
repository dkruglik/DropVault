import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createServices, ServicesProvider } from '../../../app/services';
import { ApiClient } from '../../../shared/lib/api-client';
import { fakeApi } from '../../../test/fakeApi';
import { isWebRedirect, useCheckout } from './useCheckout';

const RES_ID = '33333333-3333-4333-8333-333333333333';
const ORDER_ID = '44444444-4444-4444-8444-444444444444';
const KEY = `POST /api/reservations/${RES_ID}/checkout`;
const REDIRECT = 'http://mock-pay.test/pay/abc';

function setup(api: ReturnType<typeof fakeApi>) {
  const redirect = vi.fn();
  const services = createServices(new ApiClient({ fetchFn: api.fetchFn }));
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>{children}</ServicesProvider>
    </QueryClientProvider>
  );
  const hook = renderHook(() => useCheckout(RES_ID, redirect), { wrapper });
  return { ...hook, redirect };
}

describe('useCheckout', () => {
  it('posts checkout with CSRF and redirects the browser to the pay page', async () => {
    const api = fakeApi({ [KEY]: { body: { orderId: ORDER_ID, redirectUrl: REDIRECT } } });
    const { result, redirect } = setup(api);
    act(() => result.current.start());
    await waitFor(() => expect(redirect).toHaveBeenCalledWith(REDIRECT));
    expect(api.callsTo(KEY)[0]?.headers['X-CSRF-Token']).toBe('test-token');
    expect(result.current.isPending).toBe(true); // stays busy while the browser leaves
  });

  it('exposes a 502 as retryable, then a retry for the same reservation succeeds and clears the error', async () => {
    let calls = 0;
    const api = fakeApi({
      [KEY]: () =>
        ++calls === 1
          ? { status: 502, body: { error: { code: 'PROVIDER_UNAVAILABLE', message: 'x', errorId: '0123456789abcdef' } } }
          : { body: { orderId: ORDER_ID, redirectUrl: REDIRECT } },
    });
    const { result, redirect } = setup(api);
    act(() => result.current.start());
    await waitFor(() => expect(result.current.error?.code).toBe('PROVIDER_UNAVAILABLE'));
    expect(result.current.isPending).toBe(false);
    expect(redirect).not.toHaveBeenCalled();
    act(() => result.current.start());
    await waitFor(() => expect(redirect).toHaveBeenCalledWith(REDIRECT));
    expect(result.current.error).toBeNull();
    expect(api.callsTo(KEY)).toHaveLength(2);
  });

  it('refuses a redirect URL that is not http(s)', async () => {
    const api = fakeApi({ [KEY]: { body: { orderId: ORDER_ID, redirectUrl: 'javascript:alert(1)' } } });
    const { result, redirect } = setup(api);
    act(() => result.current.start());
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(redirect).not.toHaveBeenCalled();
  });

});

describe('useCheckout guards', () => {
  it('sends one POST when start is called twice', async () => {
    const api = fakeApi({ [KEY]: { body: { orderId: ORDER_ID, redirectUrl: REDIRECT } } });
    const { result, redirect } = setup(api);
    act(() => {
      result.current.start();
      result.current.start();
    });
    await waitFor(() => expect(redirect).toHaveBeenCalled());
    act(() => result.current.start());
    expect(api.callsTo(KEY)).toHaveLength(1);
  });

  it('becomes usable again when the page is restored from the back/forward cache', async () => {
    const api = fakeApi({ [KEY]: { body: { orderId: ORDER_ID, redirectUrl: REDIRECT } } });
    const { result } = setup(api);
    act(() => result.current.start());
    await waitFor(() => expect(result.current.isPending).toBe(true));
    act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })));
    await waitFor(() => expect(result.current.isPending).toBe(false));
  });

  it('becomes usable again when the tab is visible after a redirect that did not happen', async () => {
    const api = fakeApi({ [KEY]: { body: { orderId: ORDER_ID, redirectUrl: REDIRECT } } });
    const { result } = setup(api);
    act(() => result.current.start());
    await waitFor(() => expect(result.current.isPending).toBe(true));
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(result.current.isPending).toBe(false));
  });
});

describe('isWebRedirect', () => {
  it.each([
    ['https://pay.example/x', 'https:', true],
    ['https://pay.example/x', 'http:', true],
    ['http://localhost:4000/pay', 'http:', true],
    ['http://pay.example/x', 'https:', false],
    ['/pay/abc', 'http:', false],
    ['//pay.example/x', 'https:', false],
    ['javascript:alert(1)', 'http:', false],
    ['data:text/html,x', 'https:', false],
  ])('%s from a %s page -> %s', (url, pageProtocol, expected) => {
    expect(isWebRedirect(url, pageProtocol)).toBe(expected);
  });
});
