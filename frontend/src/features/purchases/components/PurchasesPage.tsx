import { useState } from 'react';
import { Link } from 'react-router';
import { DvButton } from '../../../shared/ds';
import { describeError, errorReference } from '../../../shared/lib/error-messages';
import { usePurchases } from '../hooks/usePurchases';
import { PurchaseItem } from './PurchaseItem';
import { ReceiptDialog } from './ReceiptDialog';
import classes from './purchases.module.css';

export function PurchasesPage() {
  const { query, items } = usePurchases();
  const [receiptId, setReceiptId] = useState<string | null>(null);

  return (
    <section className={classes.page} aria-labelledby="purchases-heading">
      <h1 id="purchases-heading">My purchases</h1>
      {query.isError && items.length === 0 ? (
        <p role="alert">
          {describeError(query.error)} {errorReference(query.error)}
        </p>
      ) : null}
      {query.isPending ? <p role="status">Loading your purchases…</p> : null}
      {query.isSuccess && items.length === 0 ? (
        <p>
          You have no purchases yet. <Link to="/">Browse drops</Link>
        </p>
      ) : null}
      {items.length > 0 ? (
        <ul className={classes.list}>
          {items.map((p) => (
            <PurchaseItem key={p.orderId} purchase={p} onReceipt={setReceiptId} />
          ))}
        </ul>
      ) : null}
      {query.isFetchNextPageError ? <p role="alert">{describeError(query.error)} Try again.</p> : null}
      {query.hasNextPage ? (
        <DvButton variant="default" loading={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
          Load more
        </DvButton>
      ) : null}
      {receiptId === null ? null : <ReceiptDialog key={receiptId} receiptId={receiptId} onClose={() => setReceiptId(null)} />}
    </section>
  );
}
