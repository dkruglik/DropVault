import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, OFFER_ID, renderApp } from '../../../test/fakeApi';
import { adminDrop, adminOrder, dropsBody, orderDetailBody, ordersBody, ORDER_ID } from './backofficeFixtures';
import { CreateDropForm } from './CreateDropForm';
import { DropsPage } from './DropsPage';
import { OrderDetailPage } from './OrderDetailPage';
import { OrdersPage } from './OrdersPage';

const KPI = { 'GET /api/admin/kpi': { body: { paidUnfulfilled: 0, refundFailed: 0 } } };
const PAUSE = `POST /api/admin/drops/${OFFER_ID}/pause`;
const GAMES = { 'GET /api/games': { body: { games: [{ id: 1, slug: 'astro', name: 'Astro Quest' }] } } };
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tick = (ms: number): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    await vi.advanceTimersByTimeAsync(20);
  });

describe('dialog focus and double submit', () => {
  it('returns focus to the opener after Cancel and after success', async () => {
    const api = fakeApi({
      ...KPI,
      'GET /api/admin/drops': { body: dropsBody([adminDrop()]) },
      [PAUSE]: { body: { id: OFFER_ID, paused: true, pausedAt: '2026-12-09T12:00:00.000Z' } },
    });
    const user = userEvent.setup();
    renderApp(<DropsPage />, api);
    const opener = await screen.findByRole('button', { name: 'Pause Gold Pack' });
    await user.click(opener);
    expect(document.activeElement).toBe(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    expect(document.activeElement).toBe(opener);
    await user.click(opener);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Pause drop' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it('sends one request for two quick clicks on the confirm button', async () => {
    const api = fakeApi({
      ...KPI,
      'GET /api/admin/drops': { body: dropsBody([adminDrop()]) },
      [PAUSE]: async () => {
        await delay(30);
        return { body: { id: OFFER_ID, paused: true, pausedAt: '2026-12-09T12:00:00.000Z' } };
      },
    });
    renderApp(<DropsPage />, api);
    fireEvent.click(await screen.findByRole('button', { name: 'Pause Gold Pack' }));
    const confirm = within(screen.getByRole('dialog')).getByRole('button', { name: 'Pause drop' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.callsTo(PAUSE)).toHaveLength(1);
  });

});

describe('pending requests and double submit', () => {
  it('ignores Esc while the request is pending', async () => {
    const api = fakeApi({
      ...KPI,
      'GET /api/admin/drops': { body: dropsBody([adminDrop()]) },
      [PAUSE]: async () => {
        await delay(50);
        return { body: { id: OFFER_ID, paused: true, pausedAt: null } };
      },
    });
    renderApp(<DropsPage />, api);
    fireEvent.click(await screen.findByRole('button', { name: 'Pause Gold Pack' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Pause drop' }));
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Cancel' }).hasAttribute('disabled')).toBe(true));
    const cancel = new Event('cancel', { cancelable: true });
    await act(async () => void dialog.dispatchEvent(cancel));
    expect(cancel.defaultPrevented).toBe(true);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('posts once when the form is submitted twice in the same tick', async () => {
    const api = fakeApi({ ...GAMES, 'POST /api/admin/drops': async () => (await delay(30), { status: 201, body: { drop: adminDrop() } }) });
    const user = userEvent.setup();
    renderApp(
      <Routes>
        <Route path="/admin/drops/new" element={<CreateDropForm />} />
        <Route path="/admin" element={<p>Drops list</p>} />
      </Routes>,
      api,
      '/admin/drops/new',
    );
    await screen.findByRole('option', { name: 'Astro Quest' });
    await user.selectOptions(screen.getByLabelText('Game'), 'Astro Quest');
    await user.type(screen.getByLabelText('Title'), 'Gold');
    await user.type(screen.getByLabelText('Total units'), '5');
    await user.type(screen.getByLabelText(/^Price/), '2');
    await user.type(screen.getByLabelText('Opens at'), '2099-12-10T10:00');
    await user.type(screen.getByLabelText('Ends at'), '2099-12-10T18:00');
    const form = screen.getByRole('button', { name: 'Create drop' }).closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    await screen.findByText('Drops list');
    expect(api.callsTo('POST /api/admin/drops')).toHaveLength(1);
  });
});

describe('polling stops and follows state', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: false }));
  afterEach(() => vi.useRealTimers());

  it('stops polling the drops after a 403 but keeps going after a 500', async () => {
    let status = 403;
    const api = fakeApi({ ...KPI, 'GET /api/admin/drops': () => ({ status, body: { error: { code: 'FORBIDDEN', message: 'x' } } }) });
    renderApp(<DropsPage />, api);
    await tick(0);
    await tick(10_000);
    expect(api.callsTo('GET /api/admin/drops')).toHaveLength(1);
    const api2 = fakeApi({ ...KPI, 'GET /api/admin/drops': () => ({ status: (status = 500), body: { error: { code: 'INTERNAL', message: 'x' } } }) });
    renderApp(<DropsPage />, api2);
    await tick(0);
    await tick(6000);
    expect(api2.callsTo('GET /api/admin/drops').length).toBeGreaterThanOrEqual(3);
  });

  it('polls the order every 2 s while the refund is pending, then stops', async () => {
    let status = 'refund_pending';
    const api = fakeApi({ [`GET /api/admin/orders/${ORDER_ID}`]: () => ({ body: orderDetailBody({ status }) }) });
    renderApp(
      <Routes>
        <Route path="/admin/orders/:id" element={<OrderDetailPage />} />
      </Routes>,
      api,
      `/admin/orders/${ORDER_ID}`,
    );
    await tick(0);
    expect(screen.getByText('Refund in progress')).toBeTruthy();
    status = 'refunded';
    await tick(2000);
    expect(screen.getByText('Refunded')).toBeTruthy();
    await tick(10_000);
    expect(api.callsTo(`GET /api/admin/orders/${ORDER_ID}`)).toHaveLength(2);
  });

  it('follows a pause done elsewhere while the dialog is open', async () => {
    let paused = false;
    const api = fakeApi({ ...KPI, 'GET /api/admin/drops': () => ({ body: dropsBody([adminDrop({ paused })]) }) });
    renderApp(<DropsPage />, api);
    await tick(0);
    fireEvent.click(screen.getByRole('button', { name: 'Pause Gold Pack' }));
    expect(screen.getByRole('heading', { name: 'Pause Gold Pack?' })).toBeTruthy();
    paused = true;
    await tick(2000);
    expect(screen.getByRole('heading', { name: 'Resume Gold Pack?' })).toBeTruthy();
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Resume drop' })).toBeTruthy();
  });
});

describe('orders URL state', () => {
  it('ignores an offerId that is not a uuid', async () => {
    const api = fakeApi({ 'GET /api/admin/orders': { body: ordersBody([adminOrder()]) } });
    renderApp(<OrdersPage />, api, '/admin/orders?offerId=not-a-uuid');
    await screen.findAllByRole('row');
    expect(new URLSearchParams(api.callsTo('GET /api/admin/orders')[0]?.search).has('offerId')).toBe(false);
  });

  it('offers a way back from an out-of-range page', async () => {
    const api = fakeApi({
      'GET /api/admin/orders': ({ url }) => ({ body: url.searchParams.get('page') === '1' ? ordersBody([adminOrder()], 1) : ordersBody([], 1, 5) }),
    });
    const user = userEvent.setup();
    renderApp(<OrdersPage />, api, '/admin/orders?page=5');
    await user.click(await screen.findByRole('button', { name: 'Back to page 1' }));
    expect(await screen.findAllByRole('row')).toHaveLength(2);
  });
});
