import { render, screen, within } from '@testing-library/react';
import { QRCodeSVG } from 'qrcode.react';
import { describe, expect, it } from 'vitest';
import { RECEIPT_QR_PREFIX } from '@dropvault/shared';
import { ReceiptQr } from './ReceiptQr';
import { RECEIPT_ID } from './purchaseFixtures';

const pathOf = (root: ParentNode): string | null => root.querySelector('svg path:last-of-type')?.getAttribute('d') ?? null;

describe('ReceiptQr', () => {
  it('encodes dropvault:receipt:<id> and names the code for assistive technology', async () => {
    render(<ReceiptQr payload={`${RECEIPT_QR_PREFIX}${RECEIPT_ID}`} receiptId={RECEIPT_ID} />);
    const image = await screen.findByRole('img', {
      name: `QR code for receipt ${RECEIPT_ID}`,
    });
    const reference = render(<QRCodeSVG value={`dropvault:receipt:${RECEIPT_ID}`} size={192} marginSize={2} />);
    expect(pathOf(image)).toBe(pathOf(reference.container));
    expect(pathOf(image)).not.toBeNull();
  });

  it('draws a different code for a different receipt', async () => {
    const other = 'ZyXwVuTsRqPoNmLkJiHgFe';
    const first = render(<ReceiptQr payload={`dropvault:receipt:${RECEIPT_ID}`} receiptId={RECEIPT_ID} />);
    const a = pathOf(await within(first.container).findByRole('img'));
    const second = render(<ReceiptQr payload={`dropvault:receipt:${other}`} receiptId={other} />);
    expect(pathOf(await within(second.container).findByRole('img'))).not.toBe(a);
  });

  it('shows the receipt id as text', async () => {
    render(<ReceiptQr payload={`dropvault:receipt:${RECEIPT_ID}`} receiptId={RECEIPT_ID} />);
    expect(await screen.findByText(RECEIPT_ID)).toBeTruthy();
  });
});
