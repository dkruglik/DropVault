import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MAX_SEARCH_LENGTH } from '@dropvault/shared';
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

describe('CatalogPage search box', () => {
  it('keeps the space between two words and sends one request for the phrase, not one per keystroke', async () => {
    const api = catalog([offerBody()]);
    renderApp(<CatalogPage />, api, '/');
    const input = (await screen.findByRole('searchbox', { name: 'Search' })) as HTMLInputElement;
    await userEvent.type(input, 'gold pack');
    expect(input.value).toBe('gold pack');
    const searches = (): string[] =>
      api.callsTo('GET /api/offers').map((c) => new URLSearchParams(c.search).get('q')).filter((q): q is string => q !== null);
    await waitFor(() => expect(searches()).toContain('gold pack'));
    expect(searches()).toEqual(['gold pack']);
  });

  it('caps the search box at the length the API accepts', async () => {
    renderApp(<CatalogPage />, catalog([]), '/');
    const input = await screen.findByRole('searchbox', { name: 'Search' });
    expect(input.getAttribute('maxlength')).toBe(String(MAX_SEARCH_LENGTH));
  });
});

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

const tick = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    await vi.advanceTimersByTimeAsync(20);
  });

describe('CatalogPage polling', () => {
  afterEach(() => {
    setVisibility('visible');
    vi.useRealTimers();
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

describe('CatalogPage rate-limited', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  const limited = { status: 429, body: { error: { code: 'RATE_LIMITED', message: 'x' } } };
  const list = { items: [offerBody()], total: 1, page: 1, pageSize: 20, serverNow: NOW };

  it('keeps the cards while a poll is rate-limited, then clears the notice when polling recovers', async () => {
    vi.useFakeTimers();
    let calls = 0;
    const api = fakeApi({
      'GET /api/games': { body: { games: [] } },
      'GET /api/offers': () => {
        calls += 1;
        return calls === 2 ? limited : { body: list };
      },
    });
    renderApp(<CatalogPage />, api, '/');
    await tick(0);
    await tick(2000);
    expect(screen.getByRole('alert').textContent).toContain('Live updates are paused for a moment');
    expect(screen.getByRole('heading', { name: 'Gold Pack' })).toBeTruthy();
    await tick(2000);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Gold Pack' })).toBeTruthy();
  });

  it('says the search was refused, not that updates are paused, when a new search is rate-limited', async () => {
    vi.useFakeTimers();
    const api = fakeApi({
      'GET /api/games': { body: { games: [] } },
      'GET /api/offers': ({ url }) => (url.searchParams.has('q') ? limited : { body: list }),
    });
    renderApp(<CatalogPage />, api, '/?q=gold');
    await tick(0);
    expect(screen.getByRole('alert').textContent).toContain('Too many searches in a short time');
  });
});
