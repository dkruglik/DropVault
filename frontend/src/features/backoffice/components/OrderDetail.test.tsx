import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { fakeApi, renderApp } from '../../../test/fakeApi';
import { orderDetailBody, ORDER_ID } from './backofficeFixtures';
import { OrderDetailPage } from './OrderDetailPage';

const GET = `GET /api/admin/orders/${ORDER_ID}`;
const tree = (
  <Routes>
    <Route path="/admin/orders/:id" element={<OrderDetailPage />} />
  </Routes>
);
const at = `/admin/orders/${ORDER_ID}`;

describe('OrderDetail (REQ-30, D42)', () => {
  it('lists every webhook delivery, duplicates included, with the order facts', async () => {
    renderApp(tree, fakeApi({ [GET]: { body: orderDetailBody({ serials: [7, 9] }) } }), at);
    const table = await screen.findByRole('table', { name: /webhook deliveries/i });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getByText('applied')).toBeTruthy();
    expect(within(rows[2]!).getByText('duplicate')).toBeTruthy();
    expect(screen.getByText('#7, #9')).toBeTruthy();
    expect(screen.getByText('alice', { selector: 'dd' })).toBeTruthy();
    expect(screen.getByText('succeeded')).toBeTruthy();
  });

  it('says when no webhook has arrived yet', async () => {
    renderApp(tree, fakeApi({ [GET]: { body: { order: { ...orderDetailBody().order, deliveries: [] } } } }), at);
    expect(await screen.findByText(/no webhook deliveries/i)).toBeTruthy();
  });

  it('shows the Refund failed badge with Retry refund, and retries after a confirm dialog', async () => {
    const failed = orderDetailBody({ status: 'refund_failed', refundReason: 'late_sold_out', refundAttempts: 6 });
    const api = fakeApi({
      [GET]: { body: failed },
      [`POST /api/admin/orders/${ORDER_ID}/refund-retry`]: { body: orderDetailBody({ status: 'refund_pending', refundReason: 'late_sold_out' }) },
    });
    const user = userEvent.setup();
    renderApp(tree, api, at);
    expect(await screen.findByText('Refund failed')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Refund order' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Retry refund' }));
    expect(api.callsTo(`POST /api/admin/orders/${ORDER_ID}/refund-retry`)).toHaveLength(0);
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Retry refund' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.callsTo(`POST /api/admin/orders/${ORDER_ID}/refund-retry`)).toHaveLength(1);
    expect(await screen.findByText('Refund in progress')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Retry refund' })).toBeNull();
  });

});

describe('OrderDetail manual refund (D23)', () => {
  it('refunds a confirmed order after a confirm dialog that says the units stay sold (D23)', async () => {
    const api = fakeApi({
      [GET]: { body: orderDetailBody() },
      [`POST /api/admin/orders/${ORDER_ID}/refund`]: { body: orderDetailBody({ status: 'refunded', refundReason: 'admin' }) },
    });
    const user = userEvent.setup();
    renderApp(tree, api, at);
    await user.click(await screen.findByRole('button', { name: 'Refund order' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/stay sold/i)).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: 'Refund' }));
    expect(await screen.findByText('Refunded')).toBeTruthy();
    expect(api.callsTo(`POST /api/admin/orders/${ORDER_ID}/refund`)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Refund order' })).toBeNull();
  });

  it('keeps the dialog open and explains NOT_REFUNDABLE', async () => {
    const api = fakeApi({
      [GET]: { body: orderDetailBody() },
      [`POST /api/admin/orders/${ORDER_ID}/refund`]: { status: 409, body: { error: { code: 'NOT_REFUNDABLE', message: 'x' } } },
    });
    const user = userEvent.setup();
    renderApp(tree, api, at);
    await user.click(await screen.findByRole('button', { name: 'Refund order' }));
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Refund' }));
    expect((await within(screen.getByRole('dialog')).findByRole('alert')).textContent).toContain('cannot be refunded');
  });
});
