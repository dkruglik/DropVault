import { act, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, renderApp } from '../../../test/fakeApi';
import { adminDrop, dropsBody } from './backofficeFixtures';
import { DropsPage } from './DropsPage';

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

const tick = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    await vi.advanceTimersByTimeAsync(20);
  });

const LIST = 'GET /api/admin/drops';

function routes(counter: { sold: number }) {
  return {
    [LIST]: () => ({ body: dropsBody([adminDrop({ available: 10 - counter.sold, sold: counter.sold })]) }),
    'GET /api/admin/kpi': { body: { paidUnfulfilled: 0, refundFailed: 0 } },
  };
}

describe('LiveStock on the drops page (REQ-29, D10)', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: false }));
  afterEach(() => {
    setVisibility('visible');
    vi.useRealTimers();
  });

  it('refreshes available, reserved and sold every 2 seconds with one request per tick', async () => {
    const counter = { sold: 0 };
    const api = fakeApi(routes(counter));
    renderApp(<DropsPage />, api);
    await tick(0);
    expect(screen.getByRole('img', { name: /10 available, 0 reserved, 0 sold/ })).toBeTruthy();
    counter.sold = 4;
    await tick(2000);
    expect(screen.getByRole('img', { name: /6 available, 0 reserved, 4 sold/ })).toBeTruthy();
    expect(api.callsTo(LIST)).toHaveLength(2);
  });

  it('pauses polling while the tab is hidden and refreshes when it returns', async () => {
    const counter = { sold: 0 };
    const api = fakeApi(routes(counter));
    renderApp(<DropsPage />, api);
    await tick(0);
    setVisibility('hidden');
    await tick(10_000);
    expect(api.callsTo(LIST)).toHaveLength(1);
    counter.sold = 7;
    setVisibility('visible');
    await tick(0);
    expect(screen.getByRole('img', { name: /3 available, 0 reserved, 7 sold/ })).toBeTruthy();
  });
});
