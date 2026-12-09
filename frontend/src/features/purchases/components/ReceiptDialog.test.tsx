import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fakeApi, renderApp } from '../../../test/fakeApi';
import { PurchasesPage } from './PurchasesPage';
import { purchase, RECEIPT_ID } from './purchaseFixtures';

const proto = HTMLDialogElement.prototype as unknown as Record<string, unknown>;
const saved = { showModal: proto.showModal, close: proto.close };

/** jsdom has no modal dialog: emulate what browsers do (open, remember the opener, restore focus, fire `close`). */
beforeEach(() => {
  let opener: Element | null = null;
  proto.showModal = function (this: HTMLDialogElement) {
    opener = document.activeElement;
    this.setAttribute('open', '');
  };
  proto.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    (opener as HTMLElement | null)?.focus();
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(() => {
  proto.showModal = saved.showModal;
  proto.close = saved.close;
});

function open(receiptStatus: number) {
  const api = fakeApi({
    'GET /api/me/purchases': { body: { purchases: [purchase()], page: 1, pageSize: 20, hasMore: false } },
    [`GET /api/receipts/${RECEIPT_ID}`]:
      receiptStatus === 200
        ? {
            body: {
              receipt: {
                id: RECEIPT_ID,
                qrPayload: `dropvault:receipt:${RECEIPT_ID}`,
                issuedAt: '2026-12-09T12:01:00.000Z',
                purchase: purchase(),
              },
            },
          }
        : { status: receiptStatus, body: { error: { code: 'NOT_FOUND', message: 'x' } } },
  });
  renderApp(
    <Routes>
      <Route path="/purchases" element={<PurchasesPage />} />
    </Routes>,
    api,
    '/purchases',
  );
  return screen.findByRole('button', { name: /Receipt for/ }).then((opener) => {
    opener.focus();
    fireEvent.click(opener);
    return opener;
  });
}

describe('ReceiptDialog', () => {
  it('Close closes the dialog and focus returns to the opener', async () => {
    const opener = await open(200);
    const dialog = await screen.findByRole('dialog');
    expect(dialog.querySelector('h2')?.textContent).toBe('Receipt');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { hidden: true })).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it('Esc (a cancel event) is not blocked and the dialog closes', async () => {
    const opener = await open(200);
    const dialog = await screen.findByRole('dialog');
    const cancel = new Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancel);
    expect(cancel.defaultPrevented).toBe(false);
    (dialog as HTMLDialogElement).close(); // what the browser does after an unprevented cancel
    await waitFor(() => expect(screen.queryByRole('dialog', { hidden: true })).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it('a receipt error inside the dialog has no My purchases link', async () => {
    await open(404);
    const alert = await screen.findByRole('alert');
    expect(alert.querySelector('a')).toBeNull();
  });
});
