import type { Receipt } from '@dropvault/shared';
import { Link } from 'react-router';
import { describeError, errorReference } from '../../../shared/lib/error-messages';
import { formatPrice } from '../../../shared/lib/format';
import { useReceipt } from '../hooks/usePurchases';
import { giftLabel, statusText } from './giftLabels';
import { ReceiptQr } from './ReceiptQr';
import classes from './purchases.module.css';

function ReceiptBody({ receipt }: { receipt: Receipt }) {
  const p = receipt.purchase;
  const gift = giftLabel(p);
  return (
    <div className={classes.receipt}>
      <ReceiptQr payload={receipt.qrPayload} receiptId={receipt.id} />
      <dl className={classes.facts}>
        <dt>Item</dt>
        <dd>
          {p.offerTitle} — {p.gameName}
        </dd>
        <dt>Quantity</dt>
        <dd>{p.quantity}</dd>
        {p.serials.length > 0 ? (
          <>
            <dt>Serials</dt>
            <dd>{p.serials.join(', ')}</dd>
          </>
        ) : null}
        <dt>Total</dt>
        <dd>{formatPrice(p.amountMinor, p.currency)}</dd>
        <dt>Status</dt>
        <dd>{statusText(p)}</dd>
        {gift === null ? null : (
          <>
            <dt>Gift</dt>
            <dd>{gift}</dd>
          </>
        )}
        <dt>Issued</dt>
        <dd>
          <time dateTime={receipt.issuedAt}>{new Date(receipt.issuedAt).toLocaleString()}</time>
        </dd>
      </dl>
    </div>
  );
}

/** Fetches and shows one receipt; shared by the dialog and the `/receipts/:id` page. */
export function ReceiptView({ id, inDialog = false }: { id: string; inDialog?: boolean }) {
  const query = useReceipt(id);
  if (query.isError) {
    return (
      <p role="alert">
        {describeError(query.error)} {errorReference(query.error)}
        {inDialog ? null : (
          <>
            {' '}
            <Link to="/purchases">My purchases</Link>
          </>
        )}
      </p>
    );
  }
  if (query.data === undefined) return <p role="status">Loading your receipt…</p>;
  return <ReceiptBody receipt={query.data.receipt} />;
}
