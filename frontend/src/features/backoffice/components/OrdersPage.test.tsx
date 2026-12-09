import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { fakeApi, renderApp } from '../../../test/fakeApi';
import { adminOrder, ordersBody, ORDER_ID } from './backofficeFixtures';
import { OrdersPage } from './OrdersPage';

describe('OrdersPage (REQ-30, REQ-21)', () => {
  it('lists orders with player, quantity or serials, time, payment status and a Refund failed badge', async () => {
    const api = fakeApi({
      'GET /api/admin/orders': {
        body: ordersBody([
          adminOrder(),
          adminOrder({ id: '66666666-6666-4666-8666-666666666666', serials: [7], quantity: 1, status: 'refund_failed', buyerHandle: 'bob', beneficiaryHandle: 'carol' }),
        ]),
      },
    });
    renderApp(<OrdersPage />, api);
    const rows = (await screen.findAllByRole('row')).slice(1);
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByRole('link', { name: /gold pack/i }).getAttribute('href')).toBe(`/admin/orders/${ORDER_ID}`);
    expect(within(rows[0]!).getByText('alice')).toBeTruthy();
    expect(within(rows[0]!).getByText('succeeded')).toBeTruthy();
    expect(within(rows[1]!).getByText('Refund failed')).toBeTruthy();
    expect(within(rows[1]!).getByText(/#7/)).toBeTruthy();
    expect(within(rows[1]!).getByText(/gift to carol/i)).toBeTruthy();
  });

  it('filters by status through the URL', async () => {
    const api = fakeApi({ 'GET /api/admin/orders': { body: ordersBody([adminOrder()]) } });
    const user = userEvent.setup();
    renderApp(<OrdersPage />, api);
    await screen.findAllByRole('row');
    await user.selectOptions(screen.getByLabelText('Status'), 'refund_failed');
    await screen.findByText('Refund failed', { selector: 'option' });
    const last = api.callsTo('GET /api/admin/orders').at(-1);
    expect(new URLSearchParams(last?.search).get('status')).toBe('refund_failed');
  });

  it('reads the initial filter from the URL and shows an empty state', async () => {
    const api = fakeApi({ 'GET /api/admin/orders': { body: ordersBody([]) } });
    renderApp(<OrdersPage />, api, '/admin/orders?status=refund_failed');
    expect(await screen.findByText(/no orders match/i)).toBeTruthy();
    expect((screen.getByLabelText('Status') as HTMLSelectElement).value).toBe('refund_failed');
    expect(new URLSearchParams(api.calls.find((c) => c.path === '/api/admin/orders')?.search).get('status')).toBe('refund_failed');
  });
});
