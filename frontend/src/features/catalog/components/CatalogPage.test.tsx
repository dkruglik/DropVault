import { act, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, OFFER_ID, offerBody, renderApp, stockBody } from '../../../test/fakeApi';
import { CatalogPage } from './CatalogPage';

const NOW = '2026-12-09T12:00:00.000Z';

function catalog(items: Record<string, unknown>[], stockAvailable = 4) {
  return fakeApi({
    'GET /api/games': { body: { games: [{ id: 1, slug: 'astro', name: 'Astro Quest' }] } },
    'GET /api/offers': { body: { items, total: items.length, page: 1, pageSize: 20, serverNow: NOW } },
    [`GET /api/offers/${OFFER_ID}/stock`]: { body: stockBody(stockAvailable, NOW) },
  });
}

// Freeze Date only (timers stay real, so findBy*/waitFor work): the countdown text cannot drift under load.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(NOW));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('CatalogPage', () => {
  it('sends the URL filters to the API and lists the offers with state and countdown', async () => {
    const upcoming = offerBody({ state: 'upcoming', opensAt: '2026-12-09T12:05:00.000Z' });
    const api = catalog([upcoming]);
    renderApp(<CatalogPage />, api, '/?q=gold&category=skin&gameIds=1&gameIds=2');
    const card = (await screen.findByRole('heading', { name: 'Gold Pack' })).closest('li') as HTMLElement;
    expect(within(card).getByText('Upcoming')).toBeTruthy();
    expect(within(card).getByTestId('countdown-time').textContent).toBe('05:00');
    const search = new URLSearchParams(api.callsTo('GET /api/offers')[0]?.search);
    expect(search.get('q')).toBe('gold');
    expect(search.get('category')).toBe('skin');
    expect(search.getAll('gameIds')).toEqual(['1', '2']);
  });

  it('shows the stock and state of the list itself, without per-offer stock requests', async () => {
    const api = catalog([
      offerBody({ remaining: 4 }),
      offerBody({ id: '44444444-4444-4444-8444-444444444444', state: 'sold_out', remaining: 0 }),
    ]);
    renderApp(<CatalogPage />, api, '/');
    expect(await screen.findAllByLabelText(/Stock: 4 available/)).toHaveLength(1);
    expect(screen.getAllByLabelText(/Stock: 0 available/)).toHaveLength(1);
    expect(api.calls.some((c) => c.path.endsWith('/stock'))).toBe(false);
  });

  it('says so when no drop matches', async () => {
    renderApp(<CatalogPage />, catalog([]), '/?q=zzz');
    expect(await screen.findByText('No drops match these filters.')).toBeTruthy();
  });
});

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('CatalogPage polling', () => {
  afterEach(() => {
    setVisibility('visible');
    vi.useRealTimers();
  });
  const tick = (ms: number): Promise<void> =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
      await vi.advanceTimersByTimeAsync(20);
    });

  it('makes one list request per 2 s, pauses while hidden and stops on unmount', async () => {
    vi.useFakeTimers();
    const api = catalog([offerBody(), offerBody({ id: '44444444-4444-4444-8444-444444444444' })]);
    const view = renderApp(<CatalogPage />, api, '/');
    await tick(0);
    expect(api.callsTo('GET /api/offers')).toHaveLength(1);
    await tick(2000);
    expect(api.callsTo('GET /api/offers')).toHaveLength(2);
    act(() => setVisibility('hidden'));
    await tick(10_000);
    expect(api.callsTo('GET /api/offers')).toHaveLength(2);
    act(() => setVisibility('visible'));
    await tick(0);
    expect(api.callsTo('GET /api/offers')).toHaveLength(3);
    view.unmount();
    await tick(10_000);
    expect(api.callsTo('GET /api/offers')).toHaveLength(3);
  });
});
