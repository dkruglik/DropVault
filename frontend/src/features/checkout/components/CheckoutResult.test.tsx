import { act, screen } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, OFFER_ID, renderApp } from '../../../test/fakeApi';
import { CheckoutResultPage } from './CheckoutResultPage';

const ORDER_ID = '44444444-4444-4444-8444-444444444444';
const KEY = `GET /api/orders/${ORDER_ID}`;
const NOW = '2026-12-09T12:00:00.000Z';

function orderBody(overrides: Record<string, unknown> = {}) {
  return {
    order: {
      id: ORDER_ID,
      offerId: OFFER_ID,
      quantity: 1,
      amountMinor: 1999,
      currency: 'USD',
      status: 'pending_payment',
      displayStatus: 'pending',
      refundReason: null,
      serials: [],
      receiptId: null,
      createdAt: NOW,
      paidAt: null,
      ...overrides,
    },
    serverNow: NOW,
  };
}

const tick = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    await vi.advanceTimersByTimeAsync(20);
  });

function setVisibility(state: 'visible' | 'hidden'): void {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

function show(api: ReturnType<typeof fakeApi>) {
  return renderApp(
    <Routes>
      <Route path="/checkout/:orderId/result" element={<CheckoutResultPage />} />
    </Routes>,
    api,
    `/checkout/${ORDER_ID}/result`,
  );
}

const cases: [string, Record<string, unknown>, string, 'status' | 'alert'][] = [
  ['confirmed', { status: 'confirmed', displayStatus: 'confirmed' }, 'Payment confirmed', 'status'],
  ['failed', { status: 'failed', displayStatus: 'failed' }, 'Payment failed', 'alert'],
  ['expired', { displayStatus: 'expired' }, 'reservation expired', 'status'],
  ['cancelled', { displayStatus: 'cancelled' }, 'reservation was cancelled', 'status'],
  ['refund_pending', { status: 'refund_pending', displayStatus: 'refund_pending', refundReason: 'late_sold_out' }, 'Refund in progress', 'status'],
  ['refund_failed', { status: 'refund_failed', displayStatus: 'refund_failed', refundReason: 'late_sold_out' }, 'Refund delayed — our team has been alerted', 'alert'],
  ['refunded sold out', { status: 'refunded', displayStatus: 'refunded', refundReason: 'late_sold_out' }, 'Payment refunded — sold out', 'status'],
  ['refunded ended', { status: 'refunded', displayStatus: 'refunded', refundReason: 'late_ended' }, 'Payment refunded — drop ended', 'status'],
  ['refunded limit', { status: 'refunded', displayStatus: 'refunded', refundReason: 'late_limit' }, 'Payment refunded — purchase limit reached', 'status'],
  ['refunded admin', { status: 'refunded', displayStatus: 'refunded', refundReason: 'admin' }, 'Refunded by support', 'status'],
];


describe('CheckoutResult', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: false }));
  afterEach(() => {
    setVisibility('visible');
    vi.useRealTimers();
  });

  it.each(cases)('shows the text for %s', async (_name, overrides, text, role) => {
    show(fakeApi({ [KEY]: { body: orderBody(overrides) } }));
    await tick(0);
    expect(screen.getByRole(role).textContent).toContain(text);
  });

  it('keeps one status region and puts failures in a separate alert', async () => {
    show(fakeApi({ [KEY]: { body: orderBody({ status: 'failed', displayStatus: 'failed' }) } }));
    await tick(0);
    expect(screen.getByRole('status').textContent).not.toContain('Payment failed');
    expect(screen.getByRole('alert').textContent).toContain('If you were charged, we will confirm your purchase or refund you.');
  });
});

describe('CheckoutResult polling', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: false }));
  afterEach(() => {
    setVisibility('visible');
    vi.useRealTimers();
  });

  it('shows waiting text while pending, then the result, and stops polling on a terminal state', async () => {
    let calls = 0;
    const api = fakeApi({
      [KEY]: () => ({
        body: ++calls < 3 ? orderBody() : orderBody({ status: 'confirmed', displayStatus: 'confirmed', receiptId: 'abc_DEF-123', serials: [4, 7] }),
      }),
    });
    show(api);
    await tick(0);
    expect(screen.getByRole('status').textContent).toContain('Waiting for the payment provider');
    await tick(2000);
    await tick(2000);
    expect(screen.getByRole('status').textContent).toContain('Payment confirmed');
    expect(screen.getByText(/Serials 4, 7/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'View receipt' }).getAttribute('href')).toBe('/receipts/abc_DEF-123');
    expect(screen.getByRole('link', { name: 'My purchases' }).getAttribute('href')).toBe('/purchases');
    await tick(10_000);
    expect(api.callsTo(KEY)).toHaveLength(3);
  });

  it('has no receipt link without a receipt id', async () => {
    show(fakeApi({ [KEY]: { body: orderBody({ status: 'refunded', displayStatus: 'refunded', refundReason: 'late_ended' }) } }));
    await tick(0);
    expect(screen.queryByRole('link', { name: 'View receipt' })).toBeNull();
    expect(screen.getByRole('link', { name: 'My purchases' })).toBeTruthy();
  });
});

describe('CheckoutResult tab and refund', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: false }));
  afterEach(() => {
    setVisibility('visible');
    vi.useRealTimers();
  });

  it('pauses polling while the tab is hidden', async () => {
    const api = fakeApi({ [KEY]: { body: orderBody() } });
    show(api);
    await tick(0);
    setVisibility('hidden');
    await tick(10_000);
    expect(api.callsTo(KEY)).toHaveLength(1);
  });

  it('keeps polling a refund in progress until it settles', async () => {
    let calls = 0;
    const refunding = { status: 'refund_pending', displayStatus: 'refund_pending', refundReason: 'late_sold_out' };
    const api = fakeApi({
      [KEY]: () => ({ body: ++calls < 2 ? orderBody(refunding) : orderBody({ status: 'refunded', displayStatus: 'refunded', refundReason: 'late_sold_out' }) }),
    });
    show(api);
    await tick(0);
    expect(screen.getByRole('status').textContent).toContain('Refund in progress');
    await tick(2000);
    expect(screen.getByRole('status').textContent).toContain('Payment refunded — sold out');
  });

  it('shows a plain error when the order cannot be loaded', async () => {
    show(fakeApi({ [KEY]: { status: 404, body: { error: { code: 'NOT_FOUND', message: 'x' } } } }));
    await tick(0);
    expect(screen.getByRole('alert').textContent).toContain('We could not find that.');
  });
});

describe('CheckoutResult late payment and refresh errors', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: false }));
  afterEach(() => vi.useRealTimers());

  it('keeps checking an expired order and shows the result when the late payment confirms', async () => {
    let calls = 0;
    const api = fakeApi({
      [KEY]: () => ({ body: ++calls < 2 ? orderBody({ displayStatus: 'expired' }) : orderBody({ status: 'confirmed', displayStatus: 'confirmed' }) }),
    });
    show(api);
    await tick(0);
    expect(screen.getByRole('status').textContent).toContain('Checking your payment…');
    await tick(2000);
    expect(screen.getByRole('status').textContent).toContain('Payment confirmed');
    expect(screen.getByRole('status').textContent).not.toContain('Checking your payment');
  });

  it('stops checking a cancelled order after about two minutes and drops the hint', async () => {
    const api = fakeApi({ [KEY]: { body: orderBody({ displayStatus: 'cancelled' }) } });
    show(api);
    await tick(0);
    await tick(125_000);
    const seen = api.callsTo(KEY).length;
    expect(seen).toBeGreaterThan(30);
    expect(screen.getByRole('status').textContent).not.toContain('Checking your payment');
    await tick(20_000);
    expect(api.callsTo(KEY)).toHaveLength(seen);
  });

  it('keeps the last result and says it is retrying when a refresh fails', async () => {
    let calls = 0;
    const api = fakeApi({
      [KEY]: () => (++calls < 2 ? { body: orderBody() } : { status: 500, body: { error: { code: 'INTERNAL', message: 'x' } } }),
    });
    show(api);
    await tick(0);
    await tick(2000);
    expect(screen.getByRole('status').textContent).toContain('Waiting for the payment provider');
    expect(screen.getByRole('status').textContent).toContain('Could not refresh; retrying');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
