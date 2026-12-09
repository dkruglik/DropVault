import { fireEvent, screen } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { fakeApi, renderApp } from '../../../test/fakeApi';
import { PurchasesPage } from './PurchasesPage';
import { purchase } from './purchaseFixtures';

const ID_A = '00000000-0000-4000-8000-0000000000a1';
const ID_B = '00000000-0000-4000-8000-0000000000b2';
const page = (purchases: unknown[], hasMore: boolean, n: number) => ({ body: { purchases, page: n, pageSize: 20, hasMore } });
const show = (api: ReturnType<typeof fakeApi>) =>
  renderApp(
    <Routes>
      <Route path="/purchases" element={<PurchasesPage />} />
    </Routes>,
    api,
    '/purchases',
  );

describe('PurchasesPage paging', () => {
  it('shows an order once when a shifted page repeats it', async () => {
    const api = fakeApi({
      'GET /api/me/purchases': ({ url }) =>
        url.searchParams.get('page') === '2'
          ? page([purchase({ orderId: ID_A, offerTitle: 'Repeated' }), purchase({ orderId: ID_B, offerTitle: 'Newer' })], false, 2)
          : page([purchase({ orderId: ID_A, offerTitle: 'Repeated' })], true, 1),
    });
    show(api);
    await screen.findByText('Repeated');
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByText('Newer');
    expect(screen.getAllByText('Repeated')).toHaveLength(1);
  });

  it('keeps the list and shows an alert when "Load more" fails', async () => {
    const api = fakeApi({
      'GET /api/me/purchases': ({ url }) =>
        url.searchParams.get('page') === '2'
          ? { status: 500, body: { error: { code: 'INTERNAL', message: 'x', errorId: 'e2' } } }
          : page([purchase({ orderId: ID_A, offerTitle: 'First page' })], true, 1),
    });
    show(api);
    await screen.findByText('First page');
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Something went wrong');
    expect(screen.getByText('First page')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Load more' })).toBeTruthy();
  });
});
