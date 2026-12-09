import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, OFFER_ID, renderApp, stockBody } from '../../../test/fakeApi';
import { useLiveStock } from './useLiveStock';

function Probe() {
  const { data } = useLiveStock(OFFER_ID);
  return <p>{data === undefined ? 'loading' : `available ${data.available}`}</p>;
}

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

/** Advances the clock, then lets the mocked response body settle. */
const tick = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    await vi.advanceTimersByTimeAsync(20);
  });

const KEY = `GET /api/offers/${OFFER_ID}/stock`;

describe('useLiveStock', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: false }));
  afterEach(() => {
    setVisibility('visible');
    vi.useRealTimers();
  });

  it('polls every 2 seconds and shows the newest stock', async () => {
    let available = 10;
    const api = fakeApi({ [KEY]: () => ({ body: stockBody(available--) }) });
    const view = renderApp(<Probe />, api);
    await tick(0);
    expect(view.getByText('available 10')).toBeTruthy();
    await tick(2000);
    expect(view.getByText('available 9')).toBeTruthy();
    await tick(2000);
    expect(view.getByText('available 8')).toBeTruthy();
    expect(api.callsTo(KEY)).toHaveLength(3);
  });

  it('stops polling while the tab is hidden and refreshes when it returns', async () => {
    const api = fakeApi({ [KEY]: { body: stockBody(5) } });
    renderApp(<Probe />, api);
    await tick(0);
    expect(api.callsTo(KEY)).toHaveLength(1);

    act(() => setVisibility('hidden'));
    await tick(10_000);
    expect(api.callsTo(KEY)).toHaveLength(1);

    act(() => setVisibility('visible'));
    await tick(0);
    expect(api.callsTo(KEY)).toHaveLength(2);
    await tick(2000);
    expect(api.callsTo(KEY)).toHaveLength(3);
  });

  it('stops polling when the component unmounts', async () => {
    const api = fakeApi({ [KEY]: { body: stockBody(5) } });
    const view = renderApp(<Probe />, api);
    await tick(0);
    view.unmount();
    await tick(10_000);
    expect(api.callsTo(KEY)).toHaveLength(1);
  });
});
