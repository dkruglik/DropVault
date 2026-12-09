import type { Purchase } from '@dropvault/shared';
import { DvBadge, DvButton } from '../../../shared/ds';
import { formatPrice } from '../../../shared/lib/format';
import { giftLabel, sentClaimNote, statusText } from './giftLabels';
import classes from './purchases.module.css';

export function PurchaseItem({ purchase: p, onReceipt }: { purchase: Purchase; onReceipt: (receiptId: string) => void }) {
  const gift = giftLabel(p);
  const note = sentClaimNote(p);
  const receiptId = p.receiptId;
  return (
    <li className={classes.item}>
      <div className={classes.itemMain}>
        <h2 className={classes.itemTitle}>{p.offerTitle}</h2>
        <p className={classes.meta}>
          {p.gameName} · {p.quantity} {p.quantity === 1 ? 'unit' : 'units'} · {formatPrice(p.amountMinor, p.currency)}
        </p>
        {gift === null ? null : (
          <p className={classes.gift}>
            <DvBadge variant="light">{gift}</DvBadge>
            {note === null ? null : <span> ({note})</span>}
          </p>
        )}
        <p>{statusText(p)}</p>
        {p.serials.length > 0 ? <p className={classes.meta}>Serials {p.serials.join(', ')}</p> : null}
        <p className={classes.meta}>
          <time dateTime={p.createdAt}>{new Date(p.createdAt).toLocaleString()}</time>
        </p>
      </div>
      {receiptId === null ? null : (
        <DvButton variant="default" onClick={() => onReceipt(receiptId)} aria-label={`Receipt for ${p.offerTitle}`}>
          Receipt
        </DvButton>
      )}
    </li>
  );
}
