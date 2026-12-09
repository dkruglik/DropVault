import { lazy, Suspense } from 'react';
import classes from './purchases.module.css';

const ReceiptQrCode = lazy(() => import('./ReceiptQrCode'));

/** The receipt QR (D33: `dropvault:receipt:<id>`) with the id as text, for staff who cannot scan. */
export function ReceiptQr({ payload, receiptId }: { payload: string; receiptId: string }) {
  return (
    <figure className={classes.qr}>
      <Suspense fallback={<p role="status">Loading QR code…</p>}>
        <ReceiptQrCode payload={payload} label={`QR code for receipt ${receiptId}`} />
      </Suspense>
      <figcaption>
        Receipt <code>{receiptId}</code>
      </figcaption>
    </figure>
  );
}
