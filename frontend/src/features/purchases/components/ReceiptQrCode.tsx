import { QRCodeSVG } from 'qrcode.react';

/** Loaded lazily by `ReceiptQr`, so the QR library stays out of the entry chunk. */
export default function ReceiptQrCode({ payload, label }: { payload: string; label: string }) {
  return <QRCodeSVG value={payload} size={192} marginSize={2} role="img" aria-label={label} title={label} />;
}
