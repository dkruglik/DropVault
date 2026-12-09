import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { fakeApi, renderApp } from '../../../test/fakeApi';
import { PurchasesPage } from './PurchasesPage';
import { purchase, RECEIPT_ID } from './purchaseFixtures';

const page = (purchases: unknown[], hasMore = false, n = 1) => ({
  body: { purchases, page: n, pageSize: 50, hasMore },
});
const show = (api: ReturnType<typeof fakeApi>) =>
  renderApp(
    <Routes>
      <Route path="/purchases" element={<PurchasesPage />} />
    </Routes>,
    api,
    '/purchases',
  );

const id = (n: number): string => `00000000-0000-4000-8000-00000000000${n}`;
const MIXED = [
  purchase({ orderId: id(1), direction: 'sent', beneficiaryHandle: 'bob', giftClaim: 'unclaimed' }),
  purchase({ orderId: id(2), direction: 'received', buyerHandle: 'carol', giftClaim: 'claimed' }),
  purchase({ orderId: id(3), direction: 'received', buyerHandle: 'dave', giftClaim: 'revoked' }),
  purchase({ orderId: id(4), quantity: 2, serials: [7, 9], offerTitle: 'Skin' }),
  purchase({ orderId: id(5), status: 'refunded', refundReason: 'late_sold_out', receiptId: null }),
  purchase({ orderId: id(6), status: 'refund_failed', refundReason: 'admin', receiptId: null }),
];

describe('PurchasesPage', () => {
  it('lists purchases with gift labels, serials and refund text', async () => {
    const api = fakeApi({ 'GET /api/me/purchases': page(MIXED) });
    show(api);
    expect(await screen.findByText('Gift for bob')).toBeTruthy();
    expect(screen.getByText('Gift from carol — claimed')).toBeTruthy();
    expect(screen.getByText('Gift from dave — revoked')).toBeTruthy();
    expect(screen.getByText(/Serials 7, 9/)).toBeTruthy();
    expect(screen.getByText('Payment refunded — sold out')).toBeTruthy();
    expect(screen.getByText('Refund delayed — our team has been alerted')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Receipt/ }).length).toBe(4);
    expect(screen.getByText('Gift for bob').closest('li')?.textContent).toContain('unclaimed');
  });
});

describe('PurchasesPage states', () => {
  it('labels an unclaimed received gift', async () => {
    show(
      fakeApi({
        'GET /api/me/purchases': page([
          purchase({
            direction: 'received',
            buyerHandle: 'carol',
            giftClaim: 'unclaimed',
          }),
        ]),
      }),
    );
    expect(await screen.findByText('Gift from carol — unclaimed')).toBeTruthy();
  });

  it('shows an empty state', async () => {
    show(fakeApi({ 'GET /api/me/purchases': page([]) }));
    expect(await screen.findByText(/no purchases yet/i)).toBeTruthy();
  });
});

describe('PurchasesPage paging and receipts', () => {
  it('loads the next page only on "Load more" and hides it when hasMore is false', async () => {
    const api = fakeApi({
      'GET /api/me/purchases': ({ url }) =>
        url.searchParams.get('page') === '2'
          ? page(
              [
                purchase({
                  orderId: '00000000-0000-4000-8000-000000000009',
                  offerTitle: 'Second page',
                }),
              ],
              false,
              2,
            )
          : page([purchase({ offerTitle: 'First page' })], true, 1),
    });
    show(api);
    await screen.findByText('First page');
    expect(api.callsTo('GET /api/me/purchases')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    await screen.findByText('Second page');
    expect(screen.getByText('First page')).toBeTruthy();
    expect(api.callsTo('GET /api/me/purchases')[1]?.search).toContain('page=2');
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });
});

describe('PurchasesPage receipt and errors', () => {
  it('opens the receipt with its QR in a dialog', async () => {
    const api = fakeApi({
      'GET /api/me/purchases': page([purchase()]),
      [`GET /api/receipts/${RECEIPT_ID}`]: {
        body: {
          receipt: {
            id: RECEIPT_ID,
            qrPayload: `dropvault:receipt:${RECEIPT_ID}`,
            issuedAt: '2026-12-09T12:01:00.000Z',
            purchase: purchase(),
          },
        },
      },
    });
    show(api);
    fireEvent.click(await screen.findByRole('button', { name: /Receipt/ }));
    const dialog = await screen.findByRole('dialog', { hidden: true });
    await waitFor(() => expect(within(dialog).getByRole('img', { hidden: true })).toBeTruthy());
    expect(within(dialog).getByText(RECEIPT_ID)).toBeTruthy();
  });

  it('shows a plain error when the list fails', async () => {
    show(
      fakeApi({
        'GET /api/me/purchases': {
          status: 500,
          body: { error: { code: 'INTERNAL', message: 'x', errorId: 'e1' } },
        },
      }),
    );
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
